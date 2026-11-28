/**
 * Manager overview, laid out for triage: fleet status bar → circuits that need
 * action (one row per circuit, worst first) → detail of the selected circuit.
 */
import { useId, useMemo, useState, type ReactNode } from 'react';
import type { CircuitView } from '../hooks/useNexusData';
import { fmt, fmtLife } from '../lib/format';
import { useApp } from '../state/app';
import type { Alert, CircuitStatus, Severity } from '../types';
import { alertText } from './alertText';
import { TrendChart } from './charts';
import { CircuitSelect } from './CircuitSelect';
import { Card, EmptyState, Num, SeverityPill, Stat, StatusPill } from './ui';

const RANK: Record<CircuitStatus, number> = { critical: 0, warning: 1, healthy: 2 };

/** One segmented bar and three counts instead of six equal tiles: criticals read first. */
export function StatusBand({ circuits }: { circuits: CircuitView[] }) {
  const { t } = useApp();
  const n = (s: CircuitStatus) => circuits.filter((c) => c.status === s).length;
  const counts = { critical: n('critical'), warning: n('warning'), healthy: n('healthy') };
  const avg = (pick: (c: CircuitView) => number) => (circuits.length ? circuits.reduce((s, c) => s + pick(c), 0) / circuits.length : 0);
  const bars = [
    { key: 'critical' as const, cls: 'bg-danger' },
    { key: 'warning' as const, cls: 'bg-warning' },
    { key: 'healthy' as const, cls: 'bg-ok' },
  ];
  return (
    <section className="card px-4 py-4" aria-label={t('band.summary')} aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="text-lg font-semibold"><Num>{circuits.length}</Num> {t('band.circuits')}</h2>
        <p className="text-sm text-muted">
          {t('band.rates', { a: `⁦${fmt(avg((c) => c.analysis.internal.rate), 3)}⁩`, b: `⁦${fmt(avg((c) => c.analysis.external.rate), 3)}⁩` })}
        </p>
      </div>
      <div className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={bars.map((b) => `${t(`status.${b.key}`)} ${counts[b.key]}`).join(', ')}>
        {bars.map((b) => (counts[b.key] > 0 ? <span key={b.key} className={`${b.cls} min-w-[6px]`} style={{ flexGrow: counts[b.key] }} /> : null))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {bars.map((b) => (
          <li key={b.key} className={`flex items-center gap-2 ${b.key === 'critical' && counts.critical > 0 ? 'font-bold text-danger-fg' : ''}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${b.cls}`} aria-hidden="true" />
            <Num className="font-semibold">{counts[b.key]}</Num>
            <span className={b.key === 'critical' && counts.critical > 0 ? '' : 'text-muted'}>{t(`status.${b.key}`)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const TRIAGE_LIMIT = 8;

export function TriageList({ circuits, selected, onSelect, onShowAll }: { circuits: CircuitView[]; selected: string; onSelect: (id: string) => void; onShowAll: () => void }) {
  const { t } = useApp();
  const rows = useMemo(
    () => circuits.filter((c) => c.status !== 'healthy').sort((a, b) => RANK[a.status] - RANK[b.status] || a.analysis.remainingLife - b.analysis.remainingLife || a.asset.id.localeCompare(b.asset.id)),
    [circuits],
  );
  const alertCount = rows.reduce((s, c) => s + c.alerts.length, 0);
  const shown = rows.slice(0, TRIAGE_LIMIT);
  return (
    <Card
      title={t('triage.title')} subtitle={t('triage.subtitle')} padded={false}
      action={rows.length > TRIAGE_LIMIT || alertCount > rows.length ? <button type="button" className="btn-ghost" onClick={onShowAll}>{t('triage.showAll', { n: alertCount })}</button> : undefined}
    >
      {rows.length === 0 ? (
        <EmptyState icon="check" title={t('alerts.empty')} hint={t('alerts.emptyHint')} />
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line" aria-live="polite">
          {shown.map((c) => {
            const top = c.alerts[0];
            const on = c.asset.id === selected;
            return (
              <li key={c.asset.id}>
                <button
                  type="button" onClick={() => onSelect(c.asset.id)} aria-current={on ? 'true' : undefined}
                  className={`flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-start transition-colors hover:bg-surface-2 ${on ? 'bg-surface-2' : ''}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Num className="text-sm font-bold">{c.asset.id}</Num>
                      <StatusPill status={c.status} />
                      {c.alerts.length > 1 && <span className="text-xs text-muted">{t('triage.more', { n: c.alerts.length - 1 })}</span>}
                    </span>
                    <span className="mt-0.5 block truncate text-sm">{top ? alertText(t, top).title : ''}</span>
                  </span>
                  <span className="shrink-0 text-end text-sm" aria-label={t('triage.lifeAria', { n: fmtLife(c.analysis.remainingLife) })}>
                    <Num className="font-semibold">{fmtLife(c.analysis.remainingLife)}</Num>
                    <span className="block text-xs text-muted">{t('unit.yr')}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** One alert, with whatever actions the screen offers. */
export function AlertRow({ alert, actions }: { alert: Alert; actions?: ReactNode }) {
  const { t } = useApp();
  const text = alertText(t, alert);
  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityPill severity={alert.severity} />
        <span className="text-sm font-semibold">{text.title}</span>
      </div>
      <p className="mt-1 text-sm leading-relaxed text-muted">{text.detail}</p>
      {actions && <div className="mt-2 flex flex-wrap gap-1">{actions}</div>}
    </div>
  );
}

export function SelectedCircuit({ circuits, circuit, onSelect, onDetails, actions }: {
  circuits: CircuitView[]; circuit: CircuitView | undefined; onSelect: (id: string) => void; onDetails: (id: string) => void; actions: (a: Alert) => ReactNode;
}) {
  const { t } = useApp();
  const uid = useId();
  if (!circuit) return null;
  const a = circuit.analysis;
  return (
    <Card
      title={<span className="flex flex-wrap items-center gap-2"><Num>{circuit.asset.id}</Num><StatusPill status={circuit.status} /><span className="text-sm font-normal text-muted">{t(`field.${circuit.asset.field}`)}</span></span>}
      action={<button type="button" className="btn-ghost" onClick={() => onDetails(circuit.asset.id)}>{t('trend.details')}</button>}
    >
      <label className="sr-only" htmlFor={`${uid}-c`}>{t('form.circuit')}</label>
      <CircuitSelect id={`${uid}-c`} circuits={circuits} value={circuit.asset.id} onChange={onSelect} />
      <div className="mt-3"><TrendChart circuit={circuit} height={240} /></div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Stat label={t('live.thickness')} value={fmt(a.currentThickness)} unit={t('unit.mm')} />
        <Stat label={t('live.total')} value={fmt(a.governingRate)} unit={t('unit.mmyr')} />
        <Stat label={t('live.remainingLife')} value={fmtLife(a.remainingLife)} unit={t('unit.yr')} />
      </div>
      <div className="-mx-4 mt-3 border-t border-line">
        {circuit.alerts.length === 0 ? (
          <p className="px-4 py-3 text-sm text-ok-fg">{t('live.noAlerts')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {circuit.alerts.map((al) => <li key={al.id}><AlertRow alert={al} actions={actions(al)} /></li>)}
          </ul>
        )}
      </div>
    </Card>
  );
}

/** Alerts tab: every alert, grouped by circuit, filterable. */
export function AlertsPanel({ alerts, actions, onOpen }: { alerts: Alert[]; actions: (a: Alert) => ReactNode; onOpen: (assetId: string) => void }) {
  const { t } = useApp();
  const uid = useId();
  const [sev, setSev] = useState<Severity | 'all'>('all');
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const by = new Map<string, Alert[]>();
    for (const a of alerts) {
      if ((sev !== 'all' && a.severity !== sev) || (q && !a.assetId.toLowerCase().includes(q))) continue;
      by.set(a.assetId, [...(by.get(a.assetId) ?? []), a]);
    }
    return [...by.entries()];
  }, [alerts, sev, query]);
  const filters: Array<{ id: Severity | 'all'; label: string }> = [
    { id: 'all', label: t('alerts.filterAll') },
    { id: 'critical', label: t('status.critical') },
    { id: 'warning', label: t('status.warning') },
  ];
  return (
    <Card title={t('alerts.title')} subtitle={`${t('alerts.subtitle')} · ${t('alerts.count', { n: alerts.length })}`} padded={false}>
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
        <div className="flex rounded-xl border border-line p-0.5" role="group" aria-label={t('alerts.filter')}>
          {filters.map((f) => (
            <button key={f.id} type="button" aria-pressed={sev === f.id} onClick={() => setSev(f.id)}
              className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold ${sev === f.id ? 'bg-accent text-white' : 'text-muted hover:text-fg'}`}>{f.label}</button>
          ))}
        </div>
        <label className="sr-only" htmlFor={`${uid}-q`}>{t('alerts.search')}</label>
        <input id={`${uid}-q`} className="input w-auto min-w-[10rem] flex-1" type="search" placeholder={t('alerts.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {groups.length === 0 ? (
        <EmptyState icon="check" title={alerts.length ? t('alerts.noMatch') : t('alerts.empty')} hint={alerts.length ? t('alerts.noMatchHint') : t('alerts.emptyHint')} />
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line" aria-live="polite">
          {groups.map(([assetId, list]) => (
            <li key={assetId}>
              <div className="flex items-center justify-between gap-2 bg-surface-2 px-4 py-2">
                <Num className="text-sm font-bold">{assetId}</Num>
                <button type="button" className="btn-ghost min-h-[44px] px-3 text-sm" onClick={() => onOpen(assetId)}>{t('trend.details')}</button>
              </div>
              <ul className="divide-y divide-line">
                {list.map((a) => <li key={a.id}><AlertRow alert={a} actions={actions(a)} /></li>)}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
