/**
 * Early-warning threshold logic — pure. Every rule fires BEFORE the danger
 * limit (t-min) is reached, so there is time to act.
 */
import type { Alert, AlertReason, CircuitStatus, Dosing, Severity } from '../types';
import { DAYS_PER_YEAR, doseInput, dosingStatus, effectiveRate, type CircuitAnalysis } from './corrosion';

export const THRESHOLDS = {
  /** Injected below this fraction of the required dose → warning. */
  dosingDeficitRatio: 0.8,
  /** Short-term rate ≥ this multiple of the long-term rate → spike. */
  spikeRatio: 2,
  /** …but only when the short-term rate is meaningful (mm/yr). */
  spikeMinRate: 0.125,
  /** Spiking at or above this rate (mm/yr) is critical. */
  spikeCriticalRate: 0.5,
  /** Margin above t-min, as a fraction of t-min. */
  tMinCriticalMargin: 0.1,
  tMinWarningMargin: 0.2,
  /** Remaining life (years). */
  lifeCriticalYears: 2.5,
  lifeWarningYears: 5,
  /** Inspection overdue by more than this many days → critical. */
  overdueCriticalDays: 365,
} as const;

export type Thresholds = { readonly [K in keyof typeof THRESHOLDS]: number };

export type AlertDraft = Omit<Alert, 'createdAt'>;

/** Display / triage order of reasons within the same severity. */
export const REASON_PRIORITY: readonly AlertReason[] = [
  'immediate_condition',
  'dosing_stopped',
  'near_tmin',
  'rate_spike',
  'inspection_overdue',
  'dosing_deficit',
];

const round = (n: number, d = 2) => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};

export function evaluateCircuit(
  analysis: CircuitAnalysis,
  dosing: Dosing | undefined,
  now: Date,
  th: Thresholds = THRESHOLDS,
): AlertDraft[] {
  const out: AlertDraft[] = [];
  const push = (reason: AlertReason, severity: Severity, params: Record<string, number>) =>
    out.push({ id: `${analysis.assetId}:${reason}`, assetId: analysis.assetId, reason, severity, params });

  // 0 — immediate-action condition (tier modeled on 49 CFR 192.933)
  if (analysis.current && analysis.immediate.immediate) {
    const im = analysis.immediate;
    push('immediate_condition', 'critical', {
      thickness: round(analysis.currentThickness),
      tMin: round(analysis.tMin),
      wallLossPct: round(im.wallLossFraction * 100, 0),
      failurePressure: round(im.failurePressureBar, 0),
      pressureRatio: round(im.pressureRatio, 2),
    });
  }

  // 1 — inhibitor dosing stopped / under-dosed
  if (dosing) {
    const d = dosingStatus(doseInput(dosing, analysis.waterCut), dosing.injectedLpd);
    if (d.requiredLpd > 0) {
      const params = {
        required: round(d.requiredLpd, 1),
        injected: round(d.injectedLpd, 1),
        deficit: round(d.deficitLpd, 1),
        achievedPpm: round(d.achievedPpm, 1),
        targetPpm: dosing.targetPpm,
        // Availability model: CR_eff = ICR·A + UCR·(1−A)
        availabilityPct: round(d.availability * 100, 0),
        projectedRate: round(effectiveRate(analysis.inhibitedRate, analysis.uninhibitedRate, d.availability)),
        fullDoseRate: round(analysis.inhibitedRate),
      };
      if (d.injectedLpd <= 0) push('dosing_stopped', 'critical', params);
      else if (d.coverage < th.dosingDeficitRatio) push('dosing_deficit', 'warning', params);
    }
  }

  if (analysis.current) {
    // 2 — corrosion rate spiking
    const st = analysis.shortTermRate;
    const lt = analysis.longTermRate;
    if (st !== null && st >= th.spikeMinRate && st >= th.spikeRatio * lt) {
      push('rate_spike', st >= th.spikeCriticalRate ? 'critical' : 'warning', {
        shortTerm: round(st),
        longTerm: round(lt),
        ratio: lt > 0 ? round(st / lt, 1) : 99,
      });
    }

    // 3 — thickness approaching t-min (by margin or by remaining life)
    const marginRatio = analysis.margin / analysis.tMin;
    const life = analysis.remainingLife;
    const critical = marginRatio <= th.tMinCriticalMargin || life <= th.lifeCriticalYears;
    const warning = marginRatio <= th.tMinWarningMargin || life <= th.lifeWarningYears;
    if (critical || warning) {
      push('near_tmin', critical ? 'critical' : 'warning', {
        thickness: round(analysis.currentThickness),
        tMin: round(analysis.tMin),
        margin: round(analysis.margin),
        remainingLife: Number.isFinite(life) ? round(life, 1) : 999,
      });
    }

    // 4 — inspection overdue
    if (analysis.nextInspection) {
      const overdueDays = (now.getTime() - new Date(analysis.nextInspection).getTime()) / 86_400_000;
      if (overdueDays > 0) {
        push('inspection_overdue', overdueDays > th.overdueCriticalDays ? 'critical' : 'warning', {
          daysOverdue: Math.ceil(overdueDays),
          intervalYears: round(analysis.inspectionIntervalYears, 1),
          yearsOverdue: round(overdueDays / DAYS_PER_YEAR, 1),
        });
      }
    }
  }
  return out;
}

export function statusFromAlerts(alerts: readonly Pick<Alert, 'severity'>[]): CircuitStatus {
  if (alerts.some((a) => a.severity === 'critical')) return 'critical';
  if (alerts.length > 0) return 'warning';
  return 'healthy';
}

/** Critical first, then by reason priority, then by circuit id. */
export function prioritize<T extends Pick<Alert, 'severity' | 'reason' | 'assetId'>>(alerts: readonly T[]): T[] {
  const sev = (s: Severity) => (s === 'critical' ? 0 : 1);
  return [...alerts].sort(
    (a, b) =>
      sev(a.severity) - sev(b.severity) ||
      REASON_PRIORITY.indexOf(a.reason) - REASON_PRIORITY.indexOf(b.reason) ||
      a.assetId.localeCompare(b.assetId),
  );
}
