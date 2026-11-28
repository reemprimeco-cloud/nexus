/**
 * Manager → Technicians: accounts, per-technician reports and location during shift.
 */
import L from 'leaflet';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { CircuitView } from '../hooks/useNexusData';
import { useNow } from '../hooks/useNow';
import { fmt, fmtCoords, fmtDate, fmtDateTime } from '../lib/format';
import { PASSWORD_MIN } from '../lib/password';
import { SHIFT_IDS } from '../lib/shift';
import { techLive, type TechLive } from '../lib/techLive';
import { techStats, type TechStats } from '../lib/techReports';
import { saveTechnicianAccount, setTechnicianActive } from '../services/nexus';
import { useApp, type Translate } from '../state/app';
import type { CircuitStatus, FieldName, LocationPing, Reading, ShiftId, Technician } from '../types';
import { createBaseMap, drawPlaceLabels } from './leafletBase';
import { SyncBadge } from './technician';
import { Card, EmptyState, Field, Icon, Modal, Num, Stat, StatusPill } from './ui';

interface Row {
  tech: Technician;
  stats: TechStats;
  live: TechLive;
}

const initials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return (parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1]![0] : '');
};
const fmtPhone = (p: string | null) => (p ? `+965 ${p.slice(0, 4)} ${p.slice(4)}` : '—');

function ago(iso: string, now: Date, t: Translate): string {
  const min = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (min < 1) return t('team.justNow');
  if (min < 60) return t('team.minutesAgo', { n: min });
  return t('team.hoursAgo', { n: Math.floor(min / 60) });
}

function StatePill({ live }: { live: TechLive }) {
  const { t } = useApp();
  if (live.state === 'disabled') return <span className="pill-danger">{t('team.disabled')}</span>;
  if (live.state === 'off') return <span className="pill-neutral">{t('team.offShift')}</span>;
  return <span className="pill-ok"><span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />{t('team.onShift')}</span>;
}

function Progress({ stats }: { stats: TechStats }) {
  const pct = Math.min(100, Math.round(stats.progress * 100));
  const tone = stats.progress >= 1 ? 'bg-ok' : stats.progress >= 0.6 ? 'bg-accent' : 'bg-warning';
  return (
    <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} dir="ltr">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ---------- maps ---------- */

function TeamMap({ rows, circuits, onSelect }: { rows: Row[]; circuits: CircuitView[]; onSelect: (id: string) => void }) {
  const { t, lang } = useApp();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const places = useRef<L.LayerGroup | null>(null);
  const people = useRef<L.LayerGroup | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = createBaseMap(el.current);
    places.current = L.layerGroup().addTo(m);
    const sites = L.layerGroup().addTo(m);
    for (const c of circuits) {
      L.circleMarker([c.asset.lat, c.asset.lng], { radius: 3, color: '#64748B', weight: 0, fillOpacity: 0.55, interactive: false }).addTo(sites);
    }
    people.current = L.layerGroup().addTo(m);
    if (circuits.length) m.fitBounds(L.latLngBounds(circuits.map((c) => [c.asset.lat, c.asset.lng] as L.LatLngTuple)).pad(0.08));
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
    // Circuits only frame the map once; positions update below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (places.current) drawPlaceLabels(places.current, lang);
  }, [lang]);

  // Markers are kept and moved, so live updates do not flicker.
  const markers = useRef(new Map<string, L.Marker>());
  useEffect(() => {
    const layer = people.current;
    if (!layer) return;
    const seen = new Set<string>();
    for (const { tech, live } of rows) {
      if (!live.position) continue;
      seen.add(tech.id);
      const label = `${tech.name} · ${fmtCoords(live.position.lat, live.position.lng)}`;
      let marker = markers.current.get(tech.id);
      if (!marker) {
        marker = L.marker([live.position.lat, live.position.lng], {
          title: tech.name,
          icon: L.divIcon({ className: `nexus-tech${live.source === 'simulated' ? ' sim' : ''}`, html: `<span>${initials(tech.name)}</span>`, iconSize: [0, 0] }),
        }).addTo(layer);
        marker.bindTooltip(label, { direction: 'top', offset: [0, -18], className: 'nexus-tip' });
        marker.on('click', () => select.current(tech.id));
        markers.current.set(tech.id, marker);
      } else {
        marker.setLatLng([live.position.lat, live.position.lng]);
        marker.setTooltipContent(label);
      }
    }
    for (const [id, marker] of markers.current) {
      if (!seen.has(id)) {
        marker.remove();
        markers.current.delete(id);
      }
    }
  }, [rows]);

  return (
    <div className="relative isolate z-0 overflow-hidden rounded-xl border border-line">
      <div ref={el} className="nexus-map h-[320px] w-full sm:h-[380px]" dir="ltr" role="application" aria-label={t('team.mapTitle')} />
    </div>
  );
}

function TrailMap({ live }: { live: TechLive }) {
  const { t, lang } = useApp();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const places = useRef<L.LayerGroup | null>(null);
  const framed = useRef(false);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = createBaseMap(el.current, { zoom: 11 });
    places.current = L.layerGroup().addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    // The map is created inside a dialog that is still laying out.
    const id = window.setTimeout(() => m.invalidateSize(), 80);
    return () => {
      window.clearTimeout(id);
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (places.current) drawPlaceLabels(places.current, lang);
  }, [lang]);

  useEffect(() => {
    const m = map.current;
    const l = layer.current;
    if (!m || !l) return;
    l.clearLayers();
    const pts = live.trail.map((p) => [p.lat, p.lng] as L.LatLngTuple);
    if (!pts.length) return;
    L.polyline(pts, { color: live.source === 'simulated' ? '#7C3AED' : '#2563EB', weight: 3, opacity: 0.85 }).addTo(l);
    L.circleMarker(pts[0]!, { radius: 5, color: '#fff', weight: 2, fillColor: '#64748B', fillOpacity: 1 }).bindTooltip(t('tech.shiftStartPoint'), { className: 'nexus-tip' }).addTo(l);
    L.circleMarker(pts[pts.length - 1]!, { radius: 8, color: '#fff', weight: 3, fillColor: live.source === 'simulated' ? '#7C3AED' : '#2563EB', fillOpacity: 1 }).addTo(l);
    if (!framed.current) {
      m.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 14 });
      framed.current = true;
    }
  }, [live, t]);

  return (
    <div className="relative isolate z-0 overflow-hidden rounded-xl border border-line">
      <div ref={el} className="nexus-map h-[260px] w-full" dir="ltr" role="application" aria-label={t('tech.location')} />
    </div>
  );
}

/* ---------- detail ---------- */

function DailyChart({ stats }: { stats: TechStats }) {
  const { t } = useApp();
  const summary = stats.daily.map((d) => `${d.day}: ${d.count}`).join('; ');
  return (
    <div dir="ltr" role="img" aria-label={`${t('tech.daily')}. ${summary}`} style={{ height: 180 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={stats.daily} margin={{ top: 8, right: 8, bottom: 0, left: -24 }}>
          <CartesianGrid stroke="rgb(var(--line))" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="day" tick={{ fill: 'rgb(var(--muted))', fontSize: 12 }} tickLine={false} axisLine={{ stroke: 'rgb(var(--line))' }} tickFormatter={(d: string) => d.slice(8)} interval={1} />
          <YAxis allowDecimals={false} tick={{ fill: 'rgb(var(--muted))', fontSize: 12 }} tickLine={false} axisLine={false} width={40} />
          <Tooltip
            cursor={{ fill: 'rgb(var(--surface-2))' }}
            contentStyle={{ background: 'rgb(var(--surface))', border: '1px solid rgb(var(--line))', borderRadius: 12, color: 'rgb(var(--fg))', fontSize: 12 }}
            formatter={(v) => [String(v), t('tech.readingsWord')]}
          />
          <Bar dataKey="count" fill="rgb(var(--accent))" radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function TechDetail({ row, readings, statusOf, now, onClose, onEdit }: {
  row: Row; readings: Reading[]; statusOf: ReadonlyMap<string, CircuitStatus>; now: Date; onClose: () => void; onEdit: () => void;
}) {
  const { t, lang } = useApp();
  const { tech, stats, live } = row;
  const [busy, setBusy] = useState(false);
  const recent = useMemo(
    () => readings.filter((r) => r.technicianId === tech.id).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8),
    [readings, tech.id],
  );
  const toggle = async () => {
    setBusy(true);
    try { await setTechnicianActive(tech, !tech.active); } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} title={`${tech.name} · ${tech.id}`}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatePill live={live} />
          <span className="pill-neutral">{t(`field.${tech.field}`)}</span>
          <span className="pill-neutral">{t(`shift.${tech.shiftId}`)}</span>
          <span className="text-muted"><Num>{fmtPhone(tech.phone)}</Num></span>
          <div className="ms-auto flex gap-2">
            <button type="button" className="btn-secondary min-h-[44px]" onClick={onEdit}><Icon name="edit" size={16} />{t('tech.edit')}</button>
            <button type="button" className={`btn min-h-[44px] border ${tech.active ? 'border-danger/40 text-danger-fg hover:bg-danger/5' : 'border-ok/40 text-ok-fg hover:bg-ok/5'}`} onClick={() => void toggle()} disabled={busy}>
              {tech.active ? t('tech.disable') : t('tech.enable')}
            </button>
          </div>
        </div>

        <Card title={t('tech.target')} subtitle={t('team.monthProgress', { n: stats.monthCount, target: stats.target })}>
          <Progress stats={stats} />
          <p className="mt-1.5 text-xs text-muted">
            <Num>{Math.round(stats.progress * 100)}%</Num>{stats.progress >= 1 ? ` · ${t('tech.overTarget')}` : ''}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label={t('tech.month')} value={stats.monthCount} />
            <Stat label={t('tech.week')} value={stats.weekCount} />
            <Stat label={t('tech.today')} value={stats.todayCount} />
            <Stat label={t('tech.circuits')} value={stats.circuits} />
            <Stat label={t('tech.findings')} value={`${stats.critical} / ${stats.warning}`} tone={stats.critical ? 'critical' : stats.warning ? 'warning' : undefined} />
            <Stat label={t('tech.pending')} value={stats.pending} tone={stats.pending ? 'warning' : undefined} />
          </div>
          <p className="mt-2 text-xs text-muted">{t('tech.lastReading')}: <Num>{fmtDateTime(stats.lastReadingAt, lang)}</Num></p>
        </Card>

        <Card title={t('tech.daily')}><DailyChart stats={stats} /></Card>

        <Card title={t('tech.location')} subtitle={live.state === 'on' ? t('tech.trailNote') : undefined}>
          {live.state !== 'on' ? (
            <p className="rounded-xl bg-surface-2 px-3 py-3 text-sm text-muted">{live.state === 'disabled' ? t('team.disabled') : t('tech.offShiftNote')}</p>
          ) : !live.position ? (
            <p className="rounded-xl bg-warning/10 px-3 py-3 text-sm text-warning-fg">{t('team.noFixYet')}</p>
          ) : (
            <>
              <TrailMap live={live} />
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs text-muted">{t('navi.me')}</dt><dd className="font-semibold"><Num>{fmtCoords(live.position.lat, live.position.lng)}</Num></dd></div>
                <div><dt className="text-xs text-muted">{t('team.lastUpdate')}</dt><dd className="font-semibold">{ago(live.position.at, now, t)}</dd></div>
                {live.nearest && <div className="col-span-2"><dt className="text-xs text-muted">{t('team.nearest')}</dt><dd className="font-semibold">{t('team.near', { id: `⁦${live.nearest.id}⁩`, km: `⁦${fmt(live.nearest.km, 1)}⁩` })}</dd></div>}
              </dl>
              <p className="mt-2 text-xs text-muted">{live.source === 'simulated' ? t('team.simulated') : t('team.device')}</p>
            </>
          )}
        </Card>

        <Card title={t('tech.recent')} padded={false}>
          {recent.length === 0 ? (
            <EmptyState icon="clipboard" title={t('tech.noReadings')} />
          ) : (
            <div className="mt-3 overflow-x-auto border-t border-line">
              <table className="w-full border-collapse">
                <thead className="bg-surface-2">
                  <tr>
                    <th scope="col" className="th">{t('table.circuit')}</th>
                    <th scope="col" className="th">{t('detail.date')}</th>
                    <th scope="col" className="th">{t('table.thickness')}</th>
                    <th scope="col" className="th">{t('table.status')}</th>
                    <th scope="col" className="th">{t('sync.synced')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {recent.map((r) => (
                    <tr key={r.id}>
                      <td className="td font-semibold"><Num>{r.assetId}</Num></td>
                      <td className="td"><Num>{fmtDate(r.date, lang)}</Num></td>
                      <td className="td"><Num>{fmt(r.thickness)}</Num></td>
                      <td className="td"><StatusPill status={statusOf.get(r.assetId) ?? 'healthy'} /></td>
                      <td className="td"><SyncBadge state={r.syncState} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </Modal>
  );
}

/* ---------- add / edit ---------- */

function TechForm({ tech, onClose }: { tech: Technician | null; onClose: () => void }) {
  const { t } = useApp();
  const uid = useId();
  const isNew = tech === null;
  const [id, setId] = useState(tech?.id ?? '');
  const [name, setName] = useState(tech?.name ?? '');
  const [phone, setPhone] = useState(tech?.phone ?? '');
  const [field, setField] = useState<FieldName>(tech?.field ?? 'Wafra');
  const [shiftId, setShiftId] = useState<ShiftId>(tech?.shiftId ?? 'A');
  const [target, setTarget] = useState(String(tech?.monthlyTarget ?? 25));
  const [active, setActive] = useState(tech?.active ?? true);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Partial<Record<'id' | 'name' | 'phone' | 'target' | 'password' | 'form', string>>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    const targetN = Number(target);
    if (!/^\d{6}$/.test(id.trim())) next.id = t('techForm.errId');
    if (!name.trim() || name.trim().length > 60) next.name = t('techForm.errName');
    if (phone.trim() && !/^[569]\d{7}$/.test(phone.replace(/\s/g, ''))) next.phone = t('techForm.errPhone');
    if (!Number.isInteger(targetN) || targetN < 1 || targetN > 500) next.target = t('techForm.errTarget');
    if ((isNew || password) && password.length < PASSWORD_MIN) next.password = t('techForm.errPassword');
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const result = await saveTechnicianAccount({
        id: id.trim(), name: name.trim(), phone: phone.replace(/\s/g, '') || null, field, shiftId,
        monthlyTarget: targetN, active, password,
      }, isNew);
      if (result === 'duplicate') setErrors({ id: t('techForm.errIdTaken') });
      else onClose();
    } catch {
      setErrors({ form: t('form.errSave') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={isNew ? t('techForm.addTitle') : t('techForm.editTitle', { name: tech.name })}>
      <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field label={t('techForm.name')} htmlFor={`${uid}-n`} error={errors.name}>
          <input id={`${uid}-n`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />
        </Field>
        <Field label={t('techForm.id')} htmlFor={`${uid}-i`} error={errors.id} hint={isNew ? undefined : t('techForm.idLocked')}>
          <input id={`${uid}-i`} className="input num" style={{ display: 'block' }} inputMode="numeric" maxLength={6} value={id} onChange={(e) => setId(e.target.value)} disabled={!isNew} autoComplete="off" />
        </Field>
        <Field label={t('techForm.phone')} htmlFor={`${uid}-p`} error={errors.phone} hint="+965">
          <input id={`${uid}-p`} className="input num" style={{ display: 'block' }} inputMode="tel" maxLength={9} placeholder="5XXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
        </Field>
        <Field label={t('techForm.target')} htmlFor={`${uid}-t`} error={errors.target}>
          <input id={`${uid}-t`} className="input num" style={{ display: 'block' }} type="number" inputMode="numeric" min={1} max={500} value={target} onChange={(e) => setTarget(e.target.value)} />
        </Field>
        <Field label={t('tech.field')} htmlFor={`${uid}-f`}>
          <select id={`${uid}-f`} className="input" value={field} onChange={(e) => setField(e.target.value as FieldName)}>
            <option value="Wafra">{t('field.Wafra')}</option>
            <option value="Khafji">{t('field.Khafji')}</option>
          </select>
        </Field>
        <Field label={t('tech.shift')} htmlFor={`${uid}-s`}>
          <select id={`${uid}-s`} className="input" value={shiftId} onChange={(e) => setShiftId(e.target.value as ShiftId)}>
            {SHIFT_IDS.map((s) => <option key={s} value={s}>{t(`shift.${s}`)}</option>)}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={isNew ? t('techForm.password') : t('techForm.passwordNew')} htmlFor={`${uid}-pw`} error={errors.password} hint={t('techForm.passwordHint')}>
            <input id={`${uid}-pw`} className="input" dir="ltr" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
          <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--accent))]" checked={active} onChange={(e) => setActive(e.target.checked)} />
          {t('techForm.active')}
        </label>
        {errors.form && <p className="text-sm font-medium text-danger-fg sm:col-span-2" role="alert">{errors.form}</p>}
        <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted sm:col-span-2">{t('techForm.demoNote')}</p>
        <div className="flex gap-2 sm:col-span-2">
          <button type="submit" className="btn-primary" disabled={busy}>{t('techForm.save')}</button>
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- page ---------- */

export function TeamPage({ circuits, technicians, readings, pings }: {
  circuits: CircuitView[]; technicians: Technician[]; readings: Reading[]; pings: LocationPing[];
}) {
  const { t } = useApp();
  const now = useNow(5_000);
  const [detail, setDetail] = useState<string | null>(null);
  const [form, setForm] = useState<{ tech: Technician | null } | null>(null);

  const statusOf = useMemo(() => new Map(circuits.map((c) => [c.asset.id, c.status])), [circuits]);
  const assets = useMemo(() => circuits.map((c) => c.asset), [circuits]);
  const rows = useMemo<Row[]>(() => technicians.map((tech) => ({
    tech,
    stats: techStats(tech.id, tech.monthlyTarget, readings, statusOf, now),
    live: techLive(tech, assets, pings, now),
  })).sort((a, b) => Number(b.live.state === 'on') - Number(a.live.state === 'on') || Number(b.tech.active) - Number(a.tech.active) || a.tech.id.localeCompare(b.tech.id)),
  [technicians, readings, statusOf, assets, pings, now]);

  const active = rows.filter((r) => r.tech.active);
  const onShift = rows.filter((r) => r.live.state === 'on');
  const teamMonth = active.reduce((s, r) => s + r.stats.monthCount, 0);
  const teamTarget = active.reduce((s, r) => s + r.stats.target, 0);
  const detailRow = rows.find((r) => r.tech.id === detail) ?? null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: t('team.kpiActive'), value: String(active.length) },
          { label: t('team.kpiOnShift'), value: String(onShift.length) },
          { label: t('team.kpiMonth'), value: String(teamMonth) },
          { label: t('team.kpiTarget'), value: `${teamTarget ? Math.round((teamMonth / teamTarget) * 100) : 0}%` },
        ].map((k) => (
          <div key={k.label} className="card px-4 py-3">
            <p className="text-xs text-muted">{k.label}</p>
            <p className="mt-1 text-2xl font-bold leading-none"><Num>{k.value}</Num></p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t('team.mapTitle')} subtitle={t('team.mapNote')}>
          <TeamMap rows={rows} circuits={circuits} onSelect={setDetail} />
          {onShift.length === 0 && <p className="mt-2 text-sm text-muted">{t('team.noneOnShift')}</p>}
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" aria-hidden="true" />{t('team.device')}</li>
            <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#7C3AED]" aria-hidden="true" />{t('team.simulated')}</li>
          </ul>
        </Card>

        <Card
          title={t('team.title')} subtitle={t('team.subtitle')} padded={false}
          action={<button type="button" className="btn-primary min-h-[44px]" onClick={() => setForm({ tech: null })}><Icon name="plus" size={16} />{t('team.add')}</button>}
        >
          {rows.length === 0 ? (
            <EmptyState icon="users" title={t('team.empty')} hint={t('team.emptyHint')} />
          ) : (
            <ul className="mt-3 divide-y divide-line border-t border-line">
              {rows.map(({ tech, stats, live }) => (
                <li key={tech.id}>
                  <button type="button" onClick={() => setDetail(tech.id)} className={`flex w-full items-start gap-3 px-4 py-3 text-start hover:bg-surface-2 ${tech.active ? '' : 'opacity-70'}`}>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent/15 text-sm font-bold text-accent-fg" aria-hidden="true">{initials(tech.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="min-w-0 truncate font-semibold">{tech.name}</span>
                        <Num className="text-xs text-muted">{tech.id}</Num>
                        <StatePill live={live} />
                      </span>
                      <span className="mt-0.5 block text-xs text-muted">{t(`field.${tech.field}`)} · {t(`shift.${tech.shiftId}`)}</span>
                      <span className="mt-2 block"><Progress stats={stats} /></span>
                      <span className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs text-muted">
                        <span>{t('team.monthProgress', { n: stats.monthCount, target: stats.target })}</span>
                        {live.position && <span>{live.nearest ? t('team.near', { id: `⁦${live.nearest.id}⁩`, km: `⁦${fmt(live.nearest.km, 1)}⁩` }) : ''} · {ago(live.position.at, now, t)}</span>}
                      </span>
                      {live.position && (
                        <span className="mt-1 flex items-center gap-1 text-xs font-semibold text-fg"><Icon name="pin" size={12} /><Num>{fmtCoords(live.position.lat, live.position.lng)}</Num></span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {detailRow && !form && (
        <TechDetail row={detailRow} readings={readings} statusOf={statusOf} now={now} onClose={() => setDetail(null)} onEdit={() => setForm({ tech: detailRow.tech })} />
      )}
      {form && <TechForm tech={form.tech} onClose={() => setForm(null)} />}
    </div>
  );
}
