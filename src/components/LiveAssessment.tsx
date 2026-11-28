import type { CircuitView } from '../hooks/useNexusData';
import { fmt, fmtDate, fmtLife } from '../lib/format';
import { useApp } from '../state/app';
import { alertText } from './alertText';
import { Card, Num, SeverityPill, Stat, StatusPill } from './ui';

/** The engine's verdict for one circuit — updates live as readings and dosing change. */
export function LiveAssessment({ circuit, compact = false }: { circuit: CircuitView; compact?: boolean }) {
  const { t, lang } = useApp();
  const a = circuit.analysis;
  const lifeTone = circuit.alerts.find((x) => x.reason === 'near_tmin')?.severity;
  return (
    <Card
      title={<span className="flex flex-wrap items-center gap-2">{t('live.title')} <Num className="text-accent-fg">{circuit.asset.id}</Num></span>}
      subtitle={t(a.governingBasis === 'short' ? 'live.basisShort' : 'live.basisLong')}
      action={<StatusPill status={circuit.status} />}
    >
      <div className={`grid grid-cols-2 gap-2 ${compact ? '' : 'md:grid-cols-4'}`} aria-live="polite">
        <Stat label={t('live.thickness')} value={fmt(a.currentThickness)} unit={t('unit.mm')} tone={lifeTone} />
        <Stat label={t('live.margin')} value={fmt(a.margin)} unit={t('unit.mm')} tone={lifeTone} />
        <Stat label={t('live.internal')} value={fmt(a.internal.rate)} unit={`${t('unit.mmyr')} · ${t(`band.${a.internalBand}`)}`} />
        <Stat label={t('live.external')} value={fmt(a.external.rate)} unit={`${t('unit.mmyr')} · ${t(`band.${a.externalBand}`)}`} />
        <Stat label={t('live.shortTerm')} value={fmt(a.shortTermRate)} unit={t('unit.mmyr')} />
        <Stat label={t('live.longTerm')} value={fmt(a.longTermRate)} unit={t('unit.mmyr')} />
        <Stat label={t('live.remainingLife')} value={fmtLife(a.remainingLife)} unit={t('unit.yr')} tone={lifeTone} />
        <Stat label={t('live.nextInspection')} value={fmtDate(a.nextInspection, lang)} tone={circuit.alerts.some((x) => x.reason === 'inspection_overdue') ? 'warning' : undefined} />
      </div>
      <div className="mt-3" aria-live="polite">
        {circuit.alerts.length === 0 ? (
          <p className="text-sm text-ok-fg">{t('live.noAlerts')}</p>
        ) : (
          <ul className="space-y-2">
            {circuit.alerts.map((al) => {
              const text = alertText(t, al);
              return (
                <li key={al.id} className={`rounded-xl border px-3 py-2 ${al.severity === 'critical' ? 'border-danger/30 bg-danger/5' : 'border-warning/30 bg-warning/5'}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityPill severity={al.severity} />
                    <span className="text-sm font-semibold">{text.title}</span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">{text.detail}</p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}
