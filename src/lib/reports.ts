/**
 * Report contents — pure. Export layer over Feature 2 (alerts) and the
 * dashboard; PDF rendering lives in services/reportPdf.ts.
 */
import { prioritize } from './alerts';
import { buildPayload, ruleExplain, type AnalystInput } from './aiAnalyst';
import { kuwaitDayKey, KUWAIT_OFFSET_MIN } from './shift';
import type { Alert, CircuitStatus, Reading, ReportRecord, ReportType } from '../types';

export interface ReportCircuit extends AnalystInput {
  readings: Reading[];
  alerts: Alert[];
  status: CircuitStatus;
}

export const DOC_PREFIX: Record<ReportType, string> = { weekly: 'KGOC-COR-WR', emergency: 'KGOC-COR-EMG' };

export function formatDocNumber(type: ReportType, year: number, seq: number): string {
  return `${DOC_PREFIX[type]}-${year}-${String(seq).padStart(3, '0')}`;
}

/** Next number in the type's yearly sequence (Kuwait calendar year). */
export function nextDocNumber(existing: readonly Pick<ReportRecord, 'docNumber'>[], type: ReportType, now: Date): string {
  const year = Number(kuwaitDayKey(now).slice(0, 4));
  const prefix = `${DOC_PREFIX[type]}-${year}-`;
  const max = existing.reduce((m, r) => (r.docNumber.startsWith(prefix) ? Math.max(m, Number(r.docNumber.slice(prefix.length)) || 0) : m), 0);
  return formatDocNumber(type, year, max + 1);
}

/** Day (Kuwait) of the next weekly report: Thursday — today if it is Thursday. */
export function nextWeeklyReportDay(now: Date): string {
  const local = new Date(now.getTime() + KUWAIT_OFFSET_MIN * 60_000);
  const add = (4 - local.getUTCDay() + 7) % 7; // 4 = Thursday
  return kuwaitDayKey(new Date(now.getTime() + add * 86_400_000));
}

export interface AlertRow {
  assetId: string;
  severity: Alert['severity'];
  reason: Alert['reason'];
  params: Alert['params'];
  recommendation: string;
}

function recommendations(c: ReportCircuit, alerts: readonly Alert[]): AlertRow[] {
  return alerts.map((a) => ({
    assetId: c.asset.id,
    severity: a.severity,
    reason: a.reason,
    params: a.params,
    // Rule-based (deterministic, offline): reports never carry model text.
    recommendation: ruleExplain(buildPayload(c, c.readings, a), c.analysis.mechanism, 'en').recommendedAction,
  }));
}

export interface WeeklyReport {
  generatedAt: string;
  counts: Record<CircuitStatus, number> & { total: number };
  avgInternal: number;
  avgExternal: number;
  /** Worst circuit: shortest remaining life. */
  controlling: ReportCircuit | null;
  alerts: AlertRow[];
  circuits: ReportCircuit[];
}

const RANK: Record<CircuitStatus, number> = { critical: 0, warning: 1, healthy: 2 };

export function weeklyReport(circuits: readonly ReportCircuit[], now: Date): WeeklyReport {
  const sorted = [...circuits].sort((a, b) => RANK[a.status] - RANK[b.status] || a.analysis.remainingLife - b.analysis.remainingLife || a.asset.id.localeCompare(b.asset.id));
  const n = circuits.length || 1;
  const controlling = circuits.reduce<ReportCircuit | null>((w, c) => (!w || c.analysis.remainingLife < w.analysis.remainingLife ? c : w), null);
  const alerts = prioritize(circuits.flatMap((c) => c.alerts)).flatMap((a) => recommendations(circuits.find((c) => c.asset.id === a.assetId)!, [a]));
  return {
    generatedAt: now.toISOString(),
    counts: {
      total: circuits.length,
      critical: circuits.filter((c) => c.status === 'critical').length,
      warning: circuits.filter((c) => c.status === 'warning').length,
      healthy: circuits.filter((c) => c.status === 'healthy').length,
    },
    avgInternal: circuits.reduce((s, c) => s + c.analysis.internal.rate, 0) / n,
    avgExternal: circuits.reduce((s, c) => s + c.analysis.external.rate, 0) / n,
    controlling,
    alerts,
    circuits: sorted,
  };
}

export interface EmergencyReport {
  generatedAt: string;
  eventAt: string;
  circuit: ReportCircuit;
  alerts: AlertRow[];
}

export function emergencyReport(circuit: ReportCircuit, eventAt: string, now: Date): EmergencyReport {
  return { generatedAt: now.toISOString(), eventAt, circuit, alerts: recommendations(circuit, prioritize(circuit.alerts)) };
}

/** Dedupe key for an automatic emergency report: one per circuit per reading. */
export const emergencyKey = (c: ReportCircuit) => `${c.asset.id}:${c.analysis.current?.id ?? 'none'}`;
