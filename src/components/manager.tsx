import { useEffect, useId, useMemo, useState } from 'react';
import type { CircuitView } from '../hooks/useNexusData';
import { DEFAULT_ACTIVE_FRACTION, DEFAULT_TARGET_PPM, dosingStatus, effectiveRate, rateBand, type RateBand } from '../lib/corrosion';
import { fmt, fmtCoords, fmtDate, fmtLife } from '../lib/format';
import { saveDosing } from '../services/nexus';
import { useApp } from '../state/app';
import type { CircuitStatus, FieldName, FlowUnit, PpmBasis } from '../types';
import { TrendChart } from './charts';
import { CircuitSelect } from './CircuitSelect';
import { LiveAssessment } from './LiveAssessment';
import { SyncBadge } from './technician';
import { Card, EmptyState, Field, Icon, Modal, Num, Stat, StatusPill } from './ui';

/* ---------- KPI tiles ---------- */

export function KpiTiles({ circuits }: { circuits: CircuitView[] }) {
  const { t } = useApp();
  const count = (s: CircuitStatus) => circuits.filter((c) => c.status === s).length;
  const avg = (pick: (c: CircuitView) => number) => (circuits.length ? circuits.reduce((sum, c) => sum + pick(c), 0) / circuits.length : 0);
  const tiles: Array<{ label: string; value: string; unit?: string; cls: string }> = [
    { label: t('kpi.active'), value: String(circuits.length), cls: 'text-fg' },
    { label: t('kpi.critical'), value: String(count('critical')), cls: 'text-danger-fg' },
    { label: t('kpi.warning'), value: String(count('warning')), cls: 'text-warning-fg' },
    { label: t('kpi.healthy'), value: String(count('healthy')), cls: 'text-ok-fg' },
    { label: t('kpi.avgInternal'), value: avg((c) => c.analysis.internal.rate).toFixed(3), unit: t('unit.mmyr'), cls: 'text-fg' },
    { label: t('kpi.avgExternal'), value: avg((c) => c.analysis.external.rate).toFixed(3), unit: t('unit.mmyr'), cls: 'text-fg' },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-live="polite">
      {tiles.map((tile) => (
        <div key={tile.label} className="card px-4 py-3">
          <p className="text-xs text-muted">{tile.label}</p>
          <p className={`mt-1 text-2xl font-bold leading-none ${tile.cls}`}>
            <Num>{tile.value}</Num>
            {tile.unit && <span className="ms-1 text-xs font-normal text-muted">{tile.unit}</span>}
          </p>
        </div>
      ))}
    </div>
  );
}

/* ---------- readings table ---------- */

const RANK: Record<CircuitStatus, number> = { critical: 0, warning: 1, healthy: 2 };

export function ReadingsTable({ circuits, onOpen }: { circuits: CircuitView[]; onOpen: (id: string) => void }) {
  const { t, lang } = useApp();
  const uid = useId();
  const [query, setQuery] = useState('');
  const [field, setField] = useState<FieldName | 'all'>('all');
  const [status, setStatus] = useState<CircuitStatus | 'all'>('all');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return circuits
      .filter((c) => (field === 'all' || c.asset.field === field) && (status === 'all' || c.status === status) && (q === '' || c.asset.id.toLowerCase().includes(q)))
      .sort((a, b) => RANK[a.status] - RANK[b.status] || a.analysis.remainingLife - b.analysis.remainingLife || a.asset.id.localeCompare(b.asset.id));
  }, [circuits, query, field, status]);

  return (
    <Card title={t('table.title')} subtitle={t('table.count', { n: rows.length, total: circuits.length })} padded={false}>
      <div className="grid gap-2 px-4 pt-3 sm:grid-cols-[1fr_auto_auto]">
        <label className="sr-only" htmlFor={`${uid}-q`}>{t('table.search')}</label>
        <input id={`${uid}-q`} className="input" type="search" placeholder={t('table.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="sr-only" htmlFor={`${uid}-f`}>{t('table.filterField')}</label>
        <select id={`${uid}-f`} className="input sm:w-40" value={field} onChange={(e) => setField(e.target.value as FieldName | 'all')}>
          <option value="all">{t('table.filterField')}: {t('common.all')}</option>
          <option value="Wafra">{t('field.Wafra')}</option>
          <option value="Khafji">{t('field.Khafji')}</option>
        </select>
        <label className="sr-only" htmlFor={`${uid}-s`}>{t('table.filterStatus')}</label>
        <select id={`${uid}-s`} className="input sm:w-40" value={status} onChange={(e) => setStatus(e.target.value as CircuitStatus | 'all')}>
          <option value="all">{t('table.filterStatus')}: {t('common.all')}</option>
          <option value="critical">{t('status.critical')}</option>
          <option value="warning">{t('status.warning')}</option>
          <option value="healthy">{t('status.healthy')}</option>
        </select>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon="list" title={t('table.empty')} hint={t('table.emptyHint')} />
      ) : (
        <div className="mt-3 max-h-[70dvh] overflow-auto border-t border-line">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 z-10 bg-surface-2">
              <tr>
                <th scope="col" className="th sticky start-0 z-10 bg-surface-2">{t('table.circuit')}</th>
                <th scope="col" className="th">{t('table.status')}</th>
                <th scope="col" className="th">{t('table.thickness')}</th>
                <th scope="col" className="th">{t('table.tmin')}</th>
                <th scope="col" className="th">{t('table.internal')}</th>
                <th scope="col" className="th">{t('table.external')}</th>
                <th scope="col" className="th">{t('table.life')}</th>
                <th scope="col" className="th">{t('table.nextInsp')}</th>
                <th scope="col" className="th">{t('table.coating')}</th>
                <th scope="col" className="th">{t('table.cp')}</th>
                <th scope="col" className="th">{t('table.field')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((c) => {
                const a = c.analysis;
                const pending = c.readings.some((r) => r.syncState === 'pending');
                return (
                  <tr key={c.asset.id} className="hover:bg-surface-2/60">
                    <th scope="row" className="td sticky start-0 bg-surface text-start font-semibold">
                      <button type="button" className="flex items-center gap-1.5 text-accent-fg underline-offset-2 hover:underline" onClick={() => onOpen(c.asset.id)} aria-label={t('table.open', { id: c.asset.id })}>
                        <Num>{c.asset.id}</Num>
                        {pending && <span className="h-2 w-2 rounded-full bg-warning" title={t('sync.pending')} />}
                      </button>
                    </th>
                    <td className="td"><StatusPill status={c.status} /></td>
                    <td className="td"><Num>{fmt(a.currentThickness)}</Num></td>
                    <td className="td text-muted"><Num>{fmt(c.asset.tMin, 1)}</Num></td>
                    <td className="td"><Num>{fmt(a.internal.rate)}</Num></td>
                    <td className="td"><Num>{fmt(a.external.rate)}</Num></td>
                    <td className={`td font-semibold ${c.alerts.some((x) => x.reason === 'near_tmin') ? (c.status === 'critical' ? 'text-danger-fg' : 'text-warning-fg') : ''}`}><Num>{fmtLife(a.remainingLife)}</Num></td>
                    <td className={`td ${c.alerts.some((x) => x.reason === 'inspection_overdue') ? 'font-semibold text-warning-fg' : ''}`}><Num>{fmtDate(a.nextInspection, lang)}</Num></td>
                    <td className="td"><Num>{a.current?.coatingGrade ?? '—'}</Num></td>
                    <td className="td"><Num>{a.current ? a.current.cpReading : '—'}</Num></td>
                    <td className="td text-muted">{t(`field.${c.asset.field}`)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="px-4 py-2 text-[11px] text-muted">{t('table.thickness')}/{t('table.tmin')}: {t('unit.mm')} · {t('table.internal')}/{t('table.external')}: {t('unit.mmyr')} · {t('table.life')}: {t('unit.yr')} · {t('table.cp')}: {t('unit.mv')}</p>
    </Card>
  );
}

/* ---------- dosing calculator ---------- */

export function DosingCalculator({ circuits, selectedId, onSelect }: { circuits: CircuitView[]; selectedId: string; onSelect: (id: string) => void }) {
  const { t } = useApp();
  const uid = useId();
  const circuit = circuits.find((c) => c.asset.id === selectedId);
  const saved = circuit?.dosing;

  const [flow, setFlow] = useState('');
  const [unit, setUnit] = useState<FlowUnit>('m3d');
  const [target, setTarget] = useState('');
  const [basis, setBasis] = useState<PpmBasis>('total');
  const [active, setActive] = useState('');
  const [injected, setInjected] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = (d: typeof saved) => {
    setFlow(d ? String(d.flowRate) : '');
    setUnit(d?.flowUnit ?? 'm3d');
    setTarget(String(d?.targetPpm ?? DEFAULT_TARGET_PPM));
    setBasis(d?.ppmBasis ?? 'total');
    setActive(String(Math.round((d?.activeFraction ?? DEFAULT_ACTIVE_FRACTION) * 100)));
    setInjected(d ? String(d.injectedLpd) : '');
  };
  // Reset the draft whenever the circuit or its stored values change.
  useEffect(() => load(saved), [selectedId, saved]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setNote(null), [selectedId]);

  const f = Number(flow);
  const p = Number(target);
  const af = Number(active) / 100;
  const i = Number(injected);
  const valid = [flow, target, active, injected].every((x) => x.trim() !== '') && [f, p, i].every((n) => Number.isFinite(n) && n >= 0) && af > 0 && af <= 1;
  const input = { flowRate: valid ? f : 0, flowUnit: unit, targetPpm: valid ? p : 0, ppmBasis: basis, activeFraction: valid ? af : 1, waterCut: circuit?.asset.waterCut ?? 0 };
  const live = dosingStatus(input, valid ? i : 0);
  const dirty = !saved || f !== saved.flowRate || unit !== saved.flowUnit || p !== saved.targetPpm || basis !== saved.ppmBasis || af !== saved.activeFraction || i !== saved.injectedLpd;
  const coveragePct = Math.min(100, Math.round(live.coverage * 100));
  const tone: CircuitStatus = !valid || live.requiredLpd === 0 ? 'healthy' : live.injectedLpd <= 0 ? 'critical' : live.coverage < 0.8 ? 'warning' : 'healthy';

  // Availability model: CR_eff = ICR·A + UCR·(1−A)
  const icr = circuit?.analysis.inhibitedRate ?? 0;
  const ucr = circuit?.analysis.uninhibitedRate ?? 0;
  const crNow = effectiveRate(icr, ucr, live.availability);
  const cr100 = effectiveRate(icr, ucr, 1);
  const cr90 = effectiveRate(icr, ucr, 0.9);

  const apply = async () => {
    if (!circuit || !valid) return;
    setBusy(true);
    try {
      await saveDosing({ assetId: circuit.asset.id, flowRate: f, flowUnit: unit, targetPpm: p, ppmBasis: basis, activeFraction: af, injectedLpd: i });
      setNote(t('dose.applied'));
    } catch {
      setNote(t('form.errSave'));
    } finally {
      setBusy(false);
    }
  };

  const numberInput = (id: string, value: string, set: (v: string) => void, step: string, extra: { max?: string } = {}) => (
    <input id={id} className="input num" style={{ display: 'block' }} type="number" inputMode="decimal" min="0" step={step} {...extra} value={value} onChange={(e) => { set(e.target.value); setNote(null); }} autoComplete="off" />
  );

  return (
    <Card title={<span className="flex items-center gap-2"><Icon name="drop" />{t('dose.title')}</span>} subtitle={t('dose.subtitle')}>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t('form.circuit')} htmlFor={`${uid}-c`}>
              <CircuitSelect id={`${uid}-c`} circuits={circuits} value={selectedId} onChange={onSelect} />
            </Field>
          </div>
          <Field label={t('dose.flow')} htmlFor={`${uid}-f`}>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">{numberInput(`${uid}-f`, flow, setFlow, '10')}</div>
              <label className="sr-only" htmlFor={`${uid}-u`}>{t('dose.flowUnit')}</label>
              <select id={`${uid}-u`} className="input w-auto" value={unit} onChange={(e) => { setUnit(e.target.value as FlowUnit); setNote(null); }}>
                <option value="m3d">{t('unit.m3d')}</option>
                <option value="bbld">{t('unit.bbld')}</option>
                <option value="Ld">{t('unit.lpd')}</option>
              </select>
            </div>
          </Field>
          <Field label={t('dose.target')} htmlFor={`${uid}-p`}>{numberInput(`${uid}-p`, target, setTarget, '1')}</Field>
          <Field label={t('dose.basis')} htmlFor={`${uid}-b`} hint={basis === 'water' ? t('dose.basisWaterHint', { wc: `\u2066${circuit?.asset.waterCut ?? 0}\u2069` }) : undefined}>
            <select id={`${uid}-b`} className="input" value={basis} onChange={(e) => { setBasis(e.target.value as PpmBasis); setNote(null); }}>
              <option value="total">{t('dose.basisTotal')}</option>
              <option value="water">{t('dose.basisWater')}</option>
            </select>
          </Field>
          <Field label={t('dose.active')} htmlFor={`${uid}-a`} hint={t('dose.activeHint')}>{numberInput(`${uid}-a`, active, setActive, '1', { max: '100' })}</Field>
          <div className="sm:col-span-2">
            <Field label={t('dose.injected')} htmlFor={`${uid}-i`} error={valid ? null : t('dose.invalid')}>{numberInput(`${uid}-i`, injected, setInjected, '0.5')}</Field>
          </div>
        </div>

        <div aria-live="polite">
          <div className="grid grid-cols-2 gap-2">
            <Stat label={t('dose.required')} value={fmt(live.requiredLpd, 1)} unit={t('unit.lpd')} />
            <Stat label={t('dose.achieved')} value={fmt(live.achievedPpm, 1)} unit={t('unit.ppm')} tone={tone === 'healthy' ? undefined : tone} />
            <div className="col-span-2">
              <Stat label={t('dose.deficit')} value={live.deficitLpd > 0 ? fmt(live.deficitLpd, 1) : '0.0'} unit={live.deficitLpd > 0 ? t('unit.lpd') : `${t('unit.lpd')} — ${t('dose.onTarget')}`} tone={live.deficitLpd > 0 ? (tone === 'healthy' ? 'warning' : tone) : 'healthy'} />
            </div>
          </div>
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-xs text-muted">
              <span>{t('dose.availability')}</span>
              <Num>A = {fmt(live.availability, 2)}</Num>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={coveragePct} aria-label={t('dose.availability')} dir="ltr">
              <div className={`h-full rounded-full transition-all ${tone === 'critical' ? 'bg-danger' : tone === 'warning' ? 'bg-warning' : 'bg-ok'}`} style={{ width: `${coveragePct}%` }} />
            </div>
          </div>
          {circuit && (
            <div className="mt-3 rounded-xl border border-line px-3 py-2.5 text-sm">
              <p className="text-xs font-semibold text-muted">{t('dose.modelTitle')}</p>
              <p className="mt-1">
                {t('dose.modelNow')} <Num className="font-bold">{fmt(crNow)}</Num> {t('unit.mmyr')}
                <span className={`ms-2 ${bandPill(rateBand(crNow))}`}>{t(`band.${rateBand(crNow)}`)}</span>
              </p>
              <p className="mt-1 text-xs text-muted">
                {t('dose.modelSensitivity', { a: `\u2066${fmt(cr100)}\u2069`, b: `\u2066${fmt(cr90)}\u2069`, x: `\u2066${fmt(cr100 > 0 ? cr90 / cr100 : 0, 1)}\u2069` })}
              </p>
              <p className="mt-1 text-[11px] text-muted">{t('dose.modelNote')}</p>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary" onClick={() => void apply()} disabled={!valid || !dirty || busy}>{t('dose.apply')}</button>
            <button type="button" className="btn-secondary" onClick={() => { load(saved); setNote(null); }} disabled={!dirty || busy}>{t('dose.revert')}</button>
            {dirty && valid && !note && <span className="pill-warning">{t('dose.unsaved')}</span>}
            {note && <span className="text-sm text-ok-fg" role="status">{note}</span>}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function bandPill(band: RateBand): string {
  return band === 'severe' ? 'pill-danger' : band === 'high' ? 'pill-danger' : band === 'moderate' ? 'pill-warning' : 'pill-ok';
}

export function DosingDeficitList({ circuits, onSelect }: { circuits: CircuitView[]; onSelect: (id: string) => void }) {
  const { t } = useApp();
  const rows = circuits.filter((c) => c.dose && c.dose.deficitLpd > 0.05 && c.dose.coverage < 0.8).sort((a, b) => (a.dose?.coverage ?? 1) - (b.dose?.coverage ?? 1));
  return (
    <Card title={t('dose.listTitle')} padded={false}>
      {rows.length === 0 ? (
        <EmptyState icon="drop" title={t('dose.listEmpty')} />
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line" aria-live="polite">
          {rows.map((c) => (
            <li key={c.asset.id}>
              <button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start hover:bg-surface-2" onClick={() => onSelect(c.asset.id)}>
                <span className="min-w-0">
                  <Num className="text-sm font-bold">{c.asset.id}</Num>
                  <span className="block text-xs text-muted">
                    <Num>{fmt(c.dose?.injectedLpd, 1)}</Num> / <Num>{fmt(c.dose?.requiredLpd, 1)}</Num> {t('unit.lpd')} · <Num>{fmt(c.dose?.achievedPpm, 1)}</Num> {t('unit.ppm')}
                  </span>
                </span>
                <span className={c.dose && c.dose.injectedLpd <= 0 ? 'pill-danger' : 'pill-warning'}><Num>−{fmt(c.dose?.deficitLpd, 1)}</Num> {t('unit.lpd')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ---------- circuit detail ---------- */

export function CircuitDetail({ circuit, onClose }: { circuit: CircuitView | null; onClose: () => void }) {
  const { t, lang } = useApp();
  if (!circuit) return null;
  const { asset } = circuit;
  const latest = circuit.analysis.current;
  const facts = (rows: Array<[string, React.ReactNode]>) => (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <Modal open onClose={onClose} title={`${asset.id} · ${t(`field.${asset.field}`)}`}>
      <div className="space-y-4">
        <LiveAssessment circuit={circuit} compact />
        <Card title={t('trend.title')}><TrendChart circuit={circuit} height={220} /></Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <Card title={t('detail.design')}>
            {facts([
              [t('detail.material'), <Num>{asset.material}</Num>],
              [t('detail.diameter'), <><Num>{asset.diameter}</Num> {t('unit.mm')}</>],
              [t('detail.original'), <><Num>{fmt(asset.originalThickness, 1)}</Num> {t('unit.mm')}</>],
              [t('live.tmin'), <><Num>{fmt(asset.tMin, 1)}</Num> {t('unit.mm')}</>],
              [t('detail.pressure'), <><Num>{asset.pressure}</Num> {t('unit.bar')}</>],
              [t('detail.installed'), <Num>{asset.installDate.slice(0, 4)}</Num>],
            ])}
          </Card>
          <Card title={t('detail.process')}>
            {facts([
              [t('detail.service'), t(`detail.service.${asset.service}`)],
              [t('detail.waterCut'), <Num>{asset.waterCut}%</Num>],
              [t('detail.h2s'), <><Num>{asset.h2s}</Num> ppm</>],
              [t('detail.co2'), <Num>{asset.co2} mol%</Num>],
              [t('detail.temp'), <Num>{asset.temp} °C</Num>],
            ])}
          </Card>
          <Card title={t('detail.external')}>
            {facts([
              [t('table.coating'), <Num>{latest?.coatingGrade ?? '—'}</Num>],
              [t('form.cp'), <Num>{latest ? latest.cpReading : '—'}</Num>],
              [t('detail.soil'), t(`detail.soil.${asset.soil}`)],
              [t('detail.position'), <Num>{fmtCoords(asset.lat, asset.lng)}</Num>],
            ])}
          </Card>
          <Card title={t('detail.dosing')}>
            {circuit.dosing && circuit.dose ? facts([
              [t('dose.required'), <><Num>{fmt(circuit.dose.requiredLpd, 1)}</Num> {t('unit.lpd')}</>],
              [t('dose.chartInjected'), <><Num>{fmt(circuit.dose.injectedLpd, 1)}</Num> {t('unit.lpd')}</>],
              [t('dose.achieved'), <><Num>{fmt(circuit.dose.achievedPpm, 1)}</Num> {t('unit.ppm')}</>],
              [t('dose.deficit'), <><Num>{fmt(circuit.dose.deficitLpd, 1)}</Num> {t('unit.lpd')}</>],
            ]) : <p className="text-sm text-muted">—</p>}
          </Card>
        </div>
        <Card title={t('detail.history')} padded={false}>
          <div className="mt-3 overflow-x-auto border-t border-line">
            <table className="w-full border-collapse">
              <thead className="bg-surface-2">
                <tr>
                  <th scope="col" className="th">{t('detail.date')}</th>
                  <th scope="col" className="th">{t('table.thickness')}</th>
                  <th scope="col" className="th">{t('table.coating')}</th>
                  <th scope="col" className="th">{t('table.cp')}</th>
                  <th scope="col" className="th">{t('sync.synced')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {[...circuit.readings].reverse().map((r) => (
                  <tr key={r.id}>
                    <td className="td"><Num>{fmtDate(r.date, lang)}</Num></td>
                    <td className="td font-semibold"><Num>{fmt(r.thickness)}</Num></td>
                    <td className="td"><Num>{r.coatingGrade}</Num></td>
                    <td className="td"><Num>{r.cpReading}</Num></td>
                    <td className="td"><SyncBadge state={r.syncState} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </Modal>
  );
}
