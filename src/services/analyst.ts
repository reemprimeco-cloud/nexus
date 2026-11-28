/**
 * AI explanations: cache, offline queue and background retry. The core app
 * never waits on this — the rule-based explanation is always available.
 */
import { repo } from '../data';
import { buildPayload, explainAlert, requestExplanation, ruleExplain, type ExplainOutcome } from '../lib/aiAnalyst';
import type { AnalystLang, AnalystPayload, AnalystResult } from '../lib/analystContract';
import type { ReportCircuit } from '../lib/reports';
import { internetUp } from '../state/signal';
import type { Alert } from '../types';

/**
 * The single-file preview build has no server function, so it always uses the
 * demo analyst. Other builds try the real model and fall back to the demo when
 * no API key is configured.
 */
const DEMO_ONLY = Boolean(import.meta.env.VITE_PREVIEW);

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** Cache key: alert + the exact computed numbers + language. New data → new explanation. */
function keyFor(alert: Pick<Alert, 'id'>, payload: AnalystPayload, lang: AnalystLang): { key: string; json: string } {
  const json = JSON.stringify(payload);
  return { key: `${alert.id}|${hash(json)}|${lang}`, json };
}

export async function explainCached(circuit: ReportCircuit, alert: Alert, lang: AnalystLang, signal?: AbortSignal): Promise<ExplainOutcome> {
  const payload = buildPayload(circuit, circuit.readings, alert);
  const { key, json } = keyFor(alert, payload, lang);
  const cached = await repo.getExplanation(key);
  if (cached?.status === 'ready' && cached.resultJson) {
    return { result: JSON.parse(cached.resultJson) as AnalystResult, source: 'llm', model: cached.model, note: null, payload };
  }
  const outcome = await explainAlert(circuit.asset, circuit.readings, { ...circuit, alert }, { lang, online: internetUp(), signal, demoOnly: DEMO_ONLY });
  if (outcome.source === 'llm') {
    const now = new Date().toISOString();
    await repo.saveExplanation({ key, alertId: alert.id, lang, status: 'ready', payloadJson: json, resultJson: JSON.stringify(outcome.result), model: outcome.model, createdAt: now, updatedAt: now });
  }
  return outcome;
}

/** Rule-based explanation, no network. */
export function explainBasic(circuit: ReportCircuit, alert: Alert, lang: AnalystLang): ExplainOutcome {
  const payload = buildPayload(circuit, circuit.readings, alert);
  return { result: ruleExplain(payload, circuit.analysis.mechanism, lang), source: 'rules', model: null, note: internetUp() ? null : 'offline', payload };
}

/** Queue an AI explanation to run when the network returns. */
export async function queueExplanation(circuit: ReportCircuit, alert: Alert, lang: AnalystLang): Promise<void> {
  const payload = buildPayload(circuit, circuit.readings, alert);
  const { key, json } = keyFor(alert, payload, lang);
  const existing = await repo.getExplanation(key);
  if (existing) return;
  const now = new Date().toISOString();
  await repo.saveExplanation({ key, alertId: alert.id, lang, status: 'queued', payloadJson: json, resultJson: null, model: null, createdAt: now, updatedAt: now });
}

export async function isQueued(circuit: ReportCircuit, alert: Alert, lang: AnalystLang): Promise<boolean> {
  const { key } = keyFor(alert, buildPayload(circuit, circuit.readings, alert), lang);
  return (await repo.getExplanation(key))?.status === 'queued';
}

let running = false;

/** Runs queued explanation requests once a connection is back. */
export async function processExplanationQueue(): Promise<number> {
  if (running || DEMO_ONLY || !internetUp()) return 0;
  running = true;
  let done = 0;
  try {
    for (const q of await repo.listQueuedExplanations()) {
      const answer = await requestExplanation(JSON.parse(q.payloadJson) as AnalystPayload, q.lang);
      if (answer.ok) {
        await repo.saveExplanation({ ...q, status: 'ready', resultJson: JSON.stringify(answer.result), model: answer.model, updatedAt: new Date().toISOString() });
        done++;
      } else if (answer.note === 'unavailable') {
        break; // no model configured — keep the queue for later
      }
    }
  } finally {
    running = false;
  }
  return done;
}
