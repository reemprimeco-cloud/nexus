import type { ReactNode } from 'react';
import { useApp } from '../state/app';
import type { Alert } from '../types';
import { alertText } from './alertText';
import { EmptyState, Num, SeverityPill } from './ui';

export function AlertList({ alerts, onOpen, limit, actions }: { alerts: Alert[]; onOpen?: (assetId: string) => void; limit?: number; actions?: (alert: Alert) => ReactNode }) {
  const { t } = useApp();
  if (alerts.length === 0) return <EmptyState title={t('alerts.empty')} hint={t('alerts.emptyHint')} />;
  const shown = limit ? alerts.slice(0, limit) : alerts;
  return (
    <ul className="divide-y divide-line" aria-live="polite">
      {shown.map((a) => {
        const text = alertText(t, a);
        const body = (
          <>
            <span className={`mt-1 h-9 w-1 shrink-0 rounded-full ${a.severity === 'critical' ? 'bg-danger' : 'bg-warning'}`} aria-hidden="true" />
            <span className="min-w-0 flex-1 text-start">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Num className="text-sm font-bold">{a.assetId}</Num>
                <SeverityPill severity={a.severity} />
              </span>
              <span className="mt-0.5 block text-sm font-medium">{text.title}</span>
              <span className="block text-xs leading-relaxed text-muted">{text.detail}</span>
            </span>
          </>
        );
        return (
          <li key={a.id}>
            {onOpen ? (
              <button type="button" className="flex w-full items-start gap-3 px-4 py-3 hover:bg-surface-2" onClick={() => onOpen(a.assetId)} aria-label={`${t('table.open', { id: a.assetId })} — ${text.title}`}>
                {body}
              </button>
            ) : (
              <div className="flex items-start gap-3 px-4 py-3">{body}</div>
            )}
            {actions && <div className="-mt-1 flex flex-wrap gap-2 pb-3 pe-4 ps-8">{actions(a)}</div>}
          </li>
        );
      })}
    </ul>
  );
}
