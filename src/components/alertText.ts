import type { Translate } from '../state/app';
import type { Alert } from '../types';

/** Wrap a value in LRI…PDI so numbers (and minus signs) stay intact inside RTL text. */
const isolate = (v: string | number) => `⁦${v}⁩`;

export function alertText(t: Translate, alert: Pick<Alert, 'reason' | 'params'>): { title: string; detail: string } {
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(alert.params)) {
    params[k] = isolate(k === 'remainingLife' && v > 50 ? '>50' : v);
  }
  return { title: t(`alerts.${alert.reason}.title`), detail: t(`alerts.${alert.reason}.detail`, params) };
}
