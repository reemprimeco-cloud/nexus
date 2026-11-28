/**
 * AI Corrosion Analyst UI — explains an alert from numbers the engine already
 * computed. Supporting capability for Feature 1 (monitoring) and Feature 2 (alerts).
 */
import { useEffect, useState } from 'react';
import type { CircuitView } from '../hooks/useNexusData';
import type { ExplainOutcome } from '../lib/aiAnalyst';
import { explainBasic, explainCached, isQueued, queueExplanation } from '../services/analyst';
import { useApp } from '../state/app';
import { useSignal } from '../state/signal';
import type { Alert } from '../types';
import { alertText } from './alertText';
import { Icon, Modal, Num, SeverityPill } from './ui';

export type ExplainMode = 'ai' | 'basic';

/** Explain / Escalate buttons under a manager-view alert. */
export function AlertActions({ alert, onExplain, onEscalate }: { alert: Alert; onExplain: (alert: Alert, mode: ExplainMode) => void; onEscalate: (alert: Alert) => void }) {
  const { t } = useApp();
  const { online } = useSignal();
  const aiReady = online;
  return (
    <>
      {aiReady ? (
        <button type="button" className="btn-secondary min-h-[36px] px-3 text-xs" onClick={() => onExplain(alert, 'ai')}>
          <Icon name="chart" size={14} />{t('ai.explain')}
        </button>
      ) : (
        <>
          <button type="button" className="btn-secondary min-h-[36px] px-3 text-xs" disabled title={t('ai.needsConnection')}>
            <Icon name="wifiOff" size={14} />{t('ai.needsConnection')}
          </button>
          <button type="button" className="btn-ghost min-h-[36px] px-3 text-xs" onClick={() => onExplain(alert, 'basic')}>{t('ai.basic')}</button>
        </>
      )}
      {alert.severity === 'critical' && (
        <button type="button" className="btn min-h-[36px] border border-danger/40 px-3 text-xs text-danger-fg hover:bg-danger/5" onClick={() => onEscalate(alert)}>
          <Icon name="alert" size={14} />{t('report.escalate')}
        </button>
      )}
    </>
  );
}

const NOTE_KEY = {
  offline: 'ai.note.offline',
  unavailable: 'ai.note.unavailable',
  ungrounded: 'ai.note.ungrounded',
  invalid: 'ai.note.invalid',
  refused: 'ai.note.refused',
  error: 'ai.note.error',
} as const;

export function ExplainPanel({ circuit, alert, mode, onClose }: { circuit: CircuitView; alert: Alert; mode: ExplainMode; onClose: () => void }) {
  const { t, lang } = useApp();
  const { online } = useSignal();
  const [outcome, setOutcome] = useState<ExplainOutcome | null>(null);
  const [failed, setFailed] = useState(false);
  const [queued, setQueued] = useState(false);

  useEffect(() => {
    setOutcome(null);
    setFailed(false);
    if (mode === 'basic') {
      setOutcome(explainBasic(circuit, alert, lang));
      void isQueued(circuit, alert, lang).then(setQueued);
      return;
    }
    const ctl = new AbortController();
    explainCached(circuit, alert, lang, ctl.signal).then(setOutcome).catch((e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setFailed(true);
    });
    return () => ctl.abort();
    // Re-run only when the alert state or language changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alert.id, JSON.stringify(alert.params), lang, mode]);

  const text = alertText(t, alert);
  const queue = async () => {
    await queueExplanation(circuit, alert, lang);
    setQueued(true);
  };

  return (
    <Modal open onClose={onClose} title={`${t('ai.title')} · ${circuit.asset.id}`}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <SeverityPill severity={alert.severity} />
          <span className="text-sm font-semibold">{text.title}</span>
        </div>

        {!outcome && !failed && (
          <div className="flex flex-col items-center gap-3 py-10 text-muted" role="status" aria-live="polite">
            <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-line border-t-accent" aria-hidden="true" />
            <p className="text-sm">{t('ai.loading')}</p>
          </div>
        )}
        {failed && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger-fg" role="alert">{t('ai.note.error')}</p>}

        {outcome && (
          <div aria-live="polite">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className={outcome.source === 'rules' ? 'pill-neutral' : outcome.source === 'demo' ? 'pill-warning' : 'pill-info'}>
                {outcome.source === 'llm' ? t('ai.sourceLlm', { model: outcome.model ?? 'Claude' }) : outcome.source === 'demo' ? t('ai.sourceDemo') : t('ai.sourceRules')}
              </span>
              <span className={outcome.result.confidence === 'high' ? 'pill-ok' : outcome.result.confidence === 'medium' ? 'pill-warning' : 'pill-danger'}>
                {t('ai.confidence')}: {t(`ai.conf.${outcome.result.confidence}`)}
              </span>
            </div>
            {outcome.source === 'demo' && (
              <p className="mb-3 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-warning-fg">{t('ai.note.demo')}</p>
            )}
            {outcome.note && (
              <p className="mb-3 rounded-xl bg-surface-2 px-3 py-2 text-xs leading-relaxed text-muted">
                {t(NOTE_KEY[outcome.note])}
              </p>
            )}
            <dl className="space-y-3 text-sm">
              {([
                ['ai.slot.metric', outcome.result.triggeringMetric],
                ['ai.slot.mechanism', outcome.result.mechanism],
                ['ai.slot.explanation', outcome.result.explanation],
                ['ai.slot.action', outcome.result.recommendedAction],
              ] as const).map(([k, v]) => (
                <div key={k} className={k === 'ai.slot.action' ? 'rounded-xl border border-accent/30 bg-accent/5 px-3 py-2' : ''}>
                  <dt className="text-xs font-semibold text-muted">{t(k)}</dt>
                  <dd className="mt-0.5 leading-relaxed" dir="auto">{v}</dd>
                </div>
              ))}
            </dl>

            {mode === 'basic' && !online && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" className="btn-secondary min-h-[40px]" onClick={() => void queue()} disabled={queued}>
                  <Icon name="sync" size={16} />{queued ? t('ai.queued') : t('ai.queue')}
                </button>
              </div>
            )}

            <details className="mt-4 rounded-xl border border-line px-3 py-2 text-xs">
              <summary className="cursor-pointer font-semibold">{t('ai.dataSent')}</summary>
              <p className="mt-2 text-muted">{t('ai.dataSentNote')}</p>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full border-collapse" dir="ltr">
                  <thead><tr className="text-start text-muted"><th className="py-1 pe-3 text-start">metric</th><th className="py-1 pe-3 text-end">value</th><th className="py-1 pe-3 text-end">threshold</th><th className="py-1 text-start">basis</th></tr></thead>
                  <tbody>
                    {outcome.payload.thresholdsCrossed.map((th, i) => (
                      <tr key={i} className="border-t border-line align-top">
                        <td className="py-1 pe-3">{th.metric}</td>
                        <td className="py-1 pe-3 text-end"><Num>{th.value} {th.unit}</Num></td>
                        <td className="py-1 pe-3 text-end"><Num>{th.threshold} {th.unit}</Num></td>
                        <td className="py-1 text-muted">{th.basis}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">{t('ai.footer')}</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
