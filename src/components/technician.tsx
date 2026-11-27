import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import type { CircuitView } from '../hooks/useNexusData';
import type { GpsState } from '../hooks/useGps';
import { fmt, fmtCoords, fmtDateTime } from '../lib/format';
import { bestFix, haversineKm, type GeoFix } from '../lib/geo';
import { submitReading, syncPending, triggerSos } from '../services/nexus';
import { useApp } from '../state/app';
import { setSignal, useSignal } from '../state/signal';
import type { CoatingGrade, Reading, SosEvent } from '../types';
import { CircuitSelect } from './CircuitSelect';
import { Card, EmptyState, Field, Icon, Modal, Num, StatusPill } from './ui';

const GRADES: CoatingGrade[] = ['A', 'B', 'C', 'D'];

/* ---------- sync badge ---------- */

export function SyncBadge({ state }: { state: Reading['syncState'] }) {
  const { t } = useApp();
  return state === 'pending' ? (
    <span className="pill-warning"><Icon name="sync" size={12} />{t('sync.pending')}</span>
  ) : (
    <span className="pill-ok"><Icon name="check" size={12} />{t('sync.synced')}</span>
  );
}

export function SyncBar({ pending }: { pending: number }) {
  const { t } = useApp();
  const { online } = useSignal();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { await syncPending(); } finally { setBusy(false); }
  };
  return (
    <div className="card flex flex-wrap items-center justify-between gap-2 px-4 py-3" role="status" aria-live="polite">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-semibold">
          {pending > 0 ? <span className="pill-warning"><Num>{pending}</Num></span> : <span className="pill-ok"><Icon name="check" size={12} /></span>}
          {pending > 0 ? t('sync.pendingCount', { n: pending }) : t('sync.allSynced')}
        </p>
        {pending > 0 && !online && <p className="mt-1 text-xs text-muted">{t('sync.offlineHint')}</p>}
      </div>
      {pending > 0 && (
        <button type="button" className="btn-secondary min-h-[40px]" onClick={() => void run()} disabled={!online || busy}>
          <Icon name="sync" size={16} className={busy ? 'animate-spin' : ''} />
          {busy ? t('sync.syncing') : t('sync.now')}
        </button>
      )}
    </div>
  );
}

/* ---------- reading form ---------- */

export function ReadingForm({ circuits, selectedId, onSelect, gps }: { circuits: CircuitView[]; selectedId: string; onSelect: (id: string) => void; gps: GpsState }) {
  const { t, userId } = useApp();
  const uid = useId();
  const circuit = circuits.find((c) => c.asset.id === selectedId);
  const last = circuit?.analysis.current ?? null;

  const [thickness, setThickness] = useState('');
  const [coating, setCoating] = useState<CoatingGrade>('B');
  const [cp, setCp] = useState('');
  const [errors, setErrors] = useState<{ thickness?: string; cp?: string }>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  /** Value the technician has been asked to double-check (below t-min or a sharp drop). */
  const [confirmValue, setConfirmValue] = useState<number | null>(null);
  const timer = useRef<number | null>(null);

  // Pre-fill external drivers from the last inspection when the circuit changes.
  useEffect(() => {
    setThickness('');
    setErrors({});
    setConfirmValue(null);
    if (last) {
      setCoating(last.coatingGrade);
      setCp(String(last.cpReading));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

  if (!circuit) return null;
  const maxThickness = Math.ceil(circuit.asset.originalThickness * 1.1);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const th = Number(thickness);
    const cpValue = Number(cp);
    const next: typeof errors = {};
    if (thickness.trim() === '' || !Number.isFinite(th) || th < 0.5 || th > maxThickness) next.thickness = t('form.errThickness', { max: maxThickness });
    if (cp.trim() === '' || !Number.isFinite(cpValue) || cpValue < -2000 || cpValue > 0) next.cp = t('form.errCp');
    setErrors(next);
    if (next.thickness || next.cp) return;

    // Guard against slips such as 0.68 for 6.8: ask once before saving a value
    // below t-min or more than 20 % under the last reading.
    const suspicious = th < circuit.asset.tMin || (last !== null && th < last.thickness * 0.8);
    if (suspicious && confirmValue !== th) {
      setConfirmValue(th);
      setNotice(null);
      return;
    }
    setConfirmValue(null);

    setBusy(true);
    setNotice(null);
    try {
      // GPS stamp — needs no network. Demo accounts on shift use their simulated position.
      const fix = gps.simulated ? gps.fix : await bestFix(5000);
      if (fix && !gps.simulated) gps.setFix(fix);
      await submitReading({
        assetId: circuit.asset.id,
        date: new Date().toISOString(),
        thickness: Math.round(th * 100) / 100,
        coatingGrade: coating,
        cpReading: Math.round(cpValue),
        lat: fix?.lat ?? null,
        lng: fix?.lng ?? null,
        accuracy: fix?.accuracy ?? null,
        technicianId: userId,
      });
      setThickness('');
      setNotice({ tone: 'ok', text: t(fix ? 'form.saved' : 'form.savedNoGps', { id: `⁦${circuit.asset.id}⁩` }) });
      // Leave the "pending sync" state visible for a moment, then try to sync.
      timer.current = window.setTimeout(() => void syncPending().catch(() => undefined), 2500);
    } catch {
      setNotice({ tone: 'error', text: t('form.errSave') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('form.title')} subtitle={t('form.subtitle')}>
      <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label={t('form.circuit')} htmlFor={`${uid}-c`}>
            <CircuitSelect id={`${uid}-c`} circuits={circuits} value={selectedId} onChange={onSelect} />
          </Field>
        </div>
        <Field
          label={t('form.thickness')} htmlFor={`${uid}-t`} error={errors.thickness}
          hint={last ? t('form.thicknessHint', { prev: `⁦${fmt(last.thickness)}⁩`, tmin: `⁦${fmt(circuit.asset.tMin, 1)}⁩` }) : undefined}
        >
          <input
            id={`${uid}-t`} className="input num" style={{ display: 'block' }} type="number" inputMode="decimal" step="0.01" min="0.5" max={maxThickness}
            value={thickness} onChange={(e) => { setThickness(e.target.value); setConfirmValue(null); }} placeholder={last ? fmt(last.thickness) : '0.00'}
            aria-invalid={errors.thickness ? true : undefined} autoComplete="off"
          />
        </Field>
        <Field label={t('form.cp')} htmlFor={`${uid}-cp`} error={errors.cp} hint={t('form.cpHint')}>
          <input
            id={`${uid}-cp`} className="input num" style={{ display: 'block' }} type="number" inputMode="numeric" step="1" min="-2000" max="0"
            value={cp} onChange={(e) => setCp(e.target.value)} placeholder="-900" aria-invalid={errors.cp ? true : undefined} autoComplete="off"
          />
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="label">{t('form.coating')}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {GRADES.map((g) => (
              <label key={g} className={`flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border px-2 text-center text-sm font-medium transition ${coating === g ? 'border-accent bg-accent/10 text-accent-fg' : 'border-line bg-surface text-fg hover:bg-surface-2'}`}>
                <input type="radio" name={`${uid}-coat`} className="sr-only" checked={coating === g} onChange={() => setCoating(g)} />
                {t(`form.coating.${g}`)}
              </label>
            ))}
          </div>
        </fieldset>
        {confirmValue !== null && (
          <div className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-warning-fg sm:col-span-2" role="alert">
            <p className="flex items-center gap-2 font-semibold"><Icon name="alert" size={16} />{t('form.confirmTitle')}</p>
            <p className="mt-1">
              {confirmValue < circuit.asset.tMin
                ? t('form.confirmBelowTmin', { value: `\u2066${fmt(confirmValue)}\u2069`, tmin: `\u2066${fmt(circuit.asset.tMin, 1)}\u2069` })
                : t('form.confirmDrop', { value: `\u2066${fmt(confirmValue)}\u2069`, prev: `\u2066${fmt(last?.thickness)}\u2069`, pct: `\u2066${last ? Math.round((1 - confirmValue / last.thickness) * 100) : 0}\u2069` })}
              {' '}{t('form.confirmAction')}
            </p>
          </div>
        )}
        <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row sm:items-center">
          <button type="submit" className="btn-primary sm:min-w-[180px]" disabled={busy}>
            <Icon name={busy ? 'sync' : 'clipboard'} size={16} className={busy ? 'animate-spin' : ''} />
            {busy ? t('form.saving') : t('form.submit')}
          </button>
          <p className={`text-sm ${notice?.tone === 'error' ? 'text-danger-fg' : 'text-ok-fg'}`} role="status" aria-live="polite">{notice?.text}</p>
        </div>
      </form>
    </Card>
  );
}

/* ---------- GPS ---------- */

export function GpsCard({ gps, target }: { gps: GpsState; target?: CircuitView }) {
  const { t, lang } = useApp();
  const { fix, locating, error } = gps;
  const distance = fix && target ? haversineKm(fix, target.asset) : null;
  return (
    <Card
      title={<span className="flex items-center gap-2"><Icon name="pin" />{t('gps.title')}</span>}
      subtitle={t('gps.offlineNote')}
      action={
        <button type="button" className="btn-secondary min-h-[40px]" onClick={() => void gps.refresh()} disabled={locating}>
          <Icon name="refresh" size={16} className={locating ? 'animate-spin' : ''} />
          {locating ? t('gps.locating') : t('gps.refresh')}
        </button>
      }
    >
      <div aria-live="polite">
        {fix ? (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div className="col-span-2">
              <dt className="text-xs text-muted">{t('gps.coords')}</dt>
              <dd className="text-lg font-semibold"><Num>{fmtCoords(fix.lat, fix.lng)}</Num></dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('gps.accuracy')}</dt>
              <dd><Num>{fix.accuracy === null ? '—' : `±${Math.round(fix.accuracy)}`}</Num> {fix.accuracy !== null && t('unit.m')}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('gps.time')}</dt>
              <dd><Num>{fmtDateTime(fix.timestamp, lang)}</Num></dd>
            </div>
            {distance !== null && target && (
              <div>
                <dt className="text-xs text-muted">{t('gps.distance', { id: `⁦${target.asset.id}⁩` })}</dt>
                <dd><Num>{distance < 10 ? distance.toFixed(2) : distance.toFixed(0)}</Num> {t('unit.km')}</dd>
              </div>
            )}
            <div className="col-span-2">
              <span className={fix.source === 'gps' ? 'pill-ok' : fix.source === 'simulated' ? 'pill-info' : 'pill-warning'}>{t(`gps.source.${fix.source}`)}</span>
            </div>
          </dl>
        ) : (
          !locating && <p className="text-sm text-muted">{t('gps.none')}</p>
        )}
        {error && <p className="mt-3 rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning-fg" role="alert">{t(`gps.err.${error}`)}</p>}
      </div>
    </Card>
  );
}

/* ---------- SOS ---------- */

type SosPhase = { step: 'idle' } | { step: 'confirm'; left: number } | { step: 'sending' } | { step: 'result'; event: SosEvent } | { step: 'error' };
const COUNTDOWN = 3;

function SosSummary({ event }: { event: SosEvent }) {
  const { t, lang } = useApp();
  const rows: Array<[string, React.ReactNode]> = [
    [t('sos.channel'), t(`sos.channel.${event.channel ?? 'none'}`)],
    [t('sos.statusLabel'), t(`sos.status.${event.status}`)],
    [t('sos.coords'), event.lat === null ? t('sos.noLocation') : <><Num>{fmtCoords(event.lat, event.lng)}</Num> <span className="text-xs text-muted">({t(`gps.source.${event.locationSource}`)})</span></>],
    [t('sos.time'), <Num>{fmtDateTime(event.updatedAt, lang)}</Num>],
  ];
  if (event.reference) rows.push([t('sos.reference'), <Num>{event.reference}</Num>]);
  return (
    <dl className="divide-y divide-line rounded-xl border border-line text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-start justify-between gap-4 px-3 py-2.5">
          <dt className="shrink-0 text-muted">{k}</dt>
          <dd className="text-end font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function useSos(simulatedFix: GeoFix | null = null) {
  const simulated = useRef(simulatedFix);
  simulated.current = simulatedFix;
  const [phase, setPhase] = useState<SosPhase>({ step: 'idle' });
  const sending = useRef(false);

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setPhase({ step: 'sending' });
    try {
      setPhase({ step: 'result', event: await triggerSos(simulated.current ?? undefined) });
    } catch {
      setPhase({ step: 'error' });
    } finally {
      sending.current = false;
    }
  };

  useEffect(() => {
    if (phase.step !== 'confirm') return;
    if (phase.left <= 0) {
      void send();
      return;
    }
    const id = window.setTimeout(() => setPhase((p) => (p.step === 'confirm' ? { step: 'confirm', left: p.left - 1 } : p)), 1000);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  return {
    phase,
    start: () => setPhase({ step: 'confirm', left: COUNTDOWN }),
    sendNow: () => void send(),
    close: () => setPhase({ step: 'idle' }),
  };
}

export function SosModal({ sos }: { sos: ReturnType<typeof useSos> }) {
  const { t } = useApp();
  const { phase } = sos;
  if (phase.step === 'idle') return null;
  const title =
    phase.step === 'result' ? t(phase.event.status === 'queued' ? 'sos.queuedTitle' : 'sos.sentTitle')
    : phase.step === 'error' ? t('common.errorTitle')
    : t('sos.confirmTitle');
  return (
    <Modal open onClose={sos.close} title={title} dismissable={phase.step !== 'sending'}>
      {phase.step === 'confirm' && (
        <div className="space-y-4 text-center">
          <div className="mx-auto grid h-24 w-24 place-items-center rounded-full bg-danger text-4xl font-bold text-white sos-pulse"><Num>{phase.left}</Num></div>
          <p className="text-sm text-muted" aria-live="assertive">{t('sos.confirmBody', { n: phase.left })}</p>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-secondary" onClick={sos.close}>{t('common.cancel')}</button>
            <button type="button" className="btn bg-danger text-white hover:brightness-110" onClick={sos.sendNow}>{t('sos.sendNow')}</button>
          </div>
        </div>
      )}
      {phase.step === 'sending' && (
        <div className="flex flex-col items-center gap-4 py-6" role="status" aria-live="assertive">
          <span className="h-12 w-12 animate-spin rounded-full border-4 border-danger/20 border-t-danger" aria-hidden="true" />
          <p className="text-sm font-medium">{t('sos.sending')}</p>
        </div>
      )}
      {phase.step === 'result' && (
        <div className="space-y-4" aria-live="assertive">
          <div className={`flex items-center gap-3 rounded-xl px-3 py-3 ${phase.event.status === 'queued' ? 'bg-warning/10 text-warning-fg' : 'bg-ok/10 text-ok-fg'}`}>
            <Icon name={phase.event.status === 'queued' ? 'alert' : 'check'} size={22} />
            <p className="text-sm font-semibold">
              {phase.event.status === 'queued' ? t('sos.queuedNote') : `${t(`sos.status.${phase.event.status}`)} — ${t(`sos.channel.${phase.event.channel ?? 'none'}`)}`}
            </p>
          </div>
          <SosSummary event={phase.event} />
          {phase.event.channel === 'satellite' && <p className="text-xs text-muted">{t('sos.satNote')}</p>}
          <p className="text-xs text-muted">{t('sos.stubNote')}</p>
          <button type="button" className="btn-primary w-full" onClick={sos.close}>{t('common.close')}</button>
        </div>
      )}
      {phase.step === 'error' && (
        <div className="space-y-4">
          <p className="rounded-xl bg-danger/10 px-3 py-3 text-sm font-semibold text-danger-fg" role="alert">{t('sos.failed')}</p>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-secondary" onClick={sos.close}>{t('common.close')}</button>
            <button type="button" className="btn bg-danger text-white" onClick={sos.sendNow}>{t('common.retry')}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function SosCard({ onTrigger }: { onTrigger: () => void }) {
  const { t } = useApp();
  return (
    <Card className="border-danger/30">
      <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-start">
        <button
          type="button" onClick={onTrigger} aria-label={t('sos.buttonLabel')}
          className="sos-pulse grid h-28 w-28 shrink-0 place-items-center rounded-full bg-danger text-3xl font-extrabold tracking-wider text-white shadow-lg transition active:scale-95"
        >
          <span dir="ltr">{t('sos.button')}</span>
        </button>
        <div>
          <h2 className="text-base font-semibold">{t('sos.title')}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">{t('sos.desc')}</p>
        </div>
      </div>
    </Card>
  );
}

export function SosLog({ events }: { events: SosEvent[] }) {
  const { t, lang } = useApp();
  return (
    <Card title={t('sos.log')} padded={false}>
      {events.length === 0 ? (
        <EmptyState icon="shield" title={t('sos.logEmpty')} />
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line" aria-live="polite">
          {events.slice(0, 8).map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-semibold">{t(`sos.channel.${e.channel ?? 'none'}`)}</p>
                <p className="text-xs text-muted"><Num>{fmtDateTime(e.createdAt, lang)}</Num> · <Num>{fmtCoords(e.lat, e.lng)}</Num></p>
                {e.attempts > 1 && <p className="text-xs text-muted">{t('sos.attempts', { n: e.attempts })}</p>}
              </div>
              <span className={e.status === 'queued' ? 'pill-warning' : 'pill-ok'}>{t(`sos.status.${e.status}`)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ---------- signal simulator ---------- */

export function SignalSimulator() {
  const { t } = useApp();
  const signal = useSignal();
  const uid = useId();
  const rows = useMemo(
    () => [
      { key: 'internet' as const, label: t('sim.internet'), icon: 'sync' as const, on: signal.internet, note: signal.deviceOnline ? null : t('sim.deviceOffline') },
      { key: 'cellular' as const, label: t('sim.cellular'), icon: 'chart' as const, on: signal.cellular, note: null },
      { key: 'satellite' as const, label: t('sim.satellite'), icon: 'satellite' as const, on: signal.satellite, note: null },
    ],
    [signal, t],
  );
  return (
    <Card title={t('sim.title')} subtitle={t('sim.desc')}>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2">
            <label htmlFor={`${uid}-${r.key}`} className="flex min-w-0 items-center gap-2 text-sm font-medium">
              <Icon name={r.icon} size={16} />
              {r.label}
              {r.note && <span className="pill-warning">{r.note}</span>}
            </label>
            <button
              id={`${uid}-${r.key}`} type="button" role="switch" aria-checked={r.on} dir="ltr"
              onClick={() => setSignal({ [r.key]: !r.on })}
              className={`relative h-7 w-12 shrink-0 rounded-full transition ${r.on ? 'bg-ok' : 'bg-muted/40'}`}
            >
              <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${r.on ? 'left-[22px]' : 'left-0.5'}`} />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ---------- readings entered on this device ---------- */

export function RecentReadings({ readings, circuits }: { readings: Reading[]; circuits: CircuitView[] }) {
  const { t, lang, userId } = useApp();
  const statusOf = useMemo(() => new Map(circuits.map((c) => [c.asset.id, c.status])), [circuits]);
  const mine = useMemo(() => readings.filter((r) => r.source === 'field' && r.technicianId === userId).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12), [readings, userId]);
  return (
    <Card title={t('recent.title')} padded={false}>
      {mine.length === 0 ? (
        <EmptyState icon="clipboard" title={t('recent.empty')} hint={t('recent.emptyHint')} />
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line" aria-live="polite">
          {mine.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0 text-sm">
                <p className="font-semibold"><Num>{r.assetId}</Num> · <Num>{fmt(r.thickness)}</Num> {t('unit.mm')}</p>
                <p className="text-xs text-muted"><Num>{fmtDateTime(r.date, lang)}</Num></p>
                <p className="flex items-center gap-1 text-xs text-muted"><Icon name="pin" size={12} /><Num>{fmtCoords(r.lat, r.lng)}</Num></p>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <StatusPill status={statusOf.get(r.assetId) ?? 'healthy'} />
                <SyncBadge state={r.syncState} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
