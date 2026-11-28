/**
 * AI Corrosion Analyst (supporting capability for Feature 1 monitoring and
 * Feature 2 alerts). Compute-then-explain:
 *   1. buildPayload() collects numbers ALREADY computed by lib/corrosion.ts
 *      plus the thresholds that were crossed.
 *   2. The model (via /api/explain, which holds the API key server-side)
 *      explains them. Its answer is checked: any number not in the payload
 *      rejects it.
 *   3. ruleExplain() composes the same four slots without a model, so the
 *      capability works offline and without an API key.
 */
import { THRESHOLDS } from './alerts';
import {
  ungroundedNumbers, validateAnalystOutput,
  type AnalystLang, type AnalystPayload, type AnalystResult, type ThresholdCrossed,
} from './analystContract';
import { RATE_BANDS, IMMEDIATE_TIER, type CircuitAnalysis, type DosingResult, type Mechanism } from './corrosion';
import type { Alert, Asset, Dosing, Reading } from '../types';

export type { AnalystPayload, AnalystResult } from './analystContract';

/** Re-inspection window by alert severity (days). Operator policy; configurable. */
export const REINSPECT_POLICY_DAYS = { critical: 7, warning: 30 } as const;

export interface AnalystInput {
  asset: Asset;
  analysis: CircuitAnalysis;
  dosing?: Dosing;
  dose: DosingResult | null;
}

const r = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function thresholdsFor(alert: Pick<Alert, 'reason' | 'params'>, a: CircuitAnalysis): ThresholdCrossed[] {
  const p = alert.params;
  const out: ThresholdCrossed[] = [];
  switch (alert.reason) {
    case 'immediate_condition':
      for (const trig of a.immediate.triggers) {
        if (trig === 'below_tmin') out.push({ metric: 'wall thickness', value: r(a.currentThickness), threshold: r(a.tMin), unit: 'mm', basis: 'Minimum required thickness t-min (API 570); immediate tier modeled on 49 CFR 192.933' });
        if (trig === 'wall_loss') out.push({ metric: 'wall loss', value: r(a.immediate.wallLossFraction * 100, 0), threshold: IMMEDIATE_TIER.wallLossFraction * 100, unit: '%', basis: 'Immediate tier modeled on 49 CFR 192.933 (operator-configurable)' });
        if (trig === 'failure_pressure') out.push({ metric: 'predicted failure pressure / operating pressure', value: r(a.immediate.pressureRatio), threshold: IMMEDIATE_TIER.failurePressureRatio, unit: 'ratio', basis: 'Immediate tier modeled on 49 CFR 192.933 (operator-configurable)' });
      }
      break;
    case 'dosing_stopped':
      out.push({ metric: 'inhibitor injected', value: p.injected ?? 0, threshold: p.required ?? 0, unit: 'L/day', basis: 'Required dose = Q × ppm / 1e6 / active fraction' });
      break;
    case 'dosing_deficit':
      out.push({ metric: 'inhibitor availability', value: p.availabilityPct ?? 0, threshold: THRESHOLDS.dosingDeficitRatio * 100, unit: '%', basis: 'NEXUS under-dosing rule (configurable)' });
      break;
    case 'rate_spike':
      out.push({ metric: 'short-term corrosion rate', value: p.shortTerm ?? 0, threshold: r((p.longTerm ?? 0) * THRESHOLDS.spikeRatio), unit: 'mm/yr', basis: 'Rate spike rule: short-term ≥ 2 × long-term (API 570 rates)' });
      break;
    case 'near_tmin':
      out.push({ metric: 'margin above t-min', value: p.margin ?? 0, threshold: r(a.tMin * THRESHOLDS.tMinWarningMargin), unit: 'mm', basis: 'NEXUS early-warning band: margin ≤ 20 % of t-min (configurable)' });
      if (Number.isFinite(a.remainingLife) && a.remainingLife <= THRESHOLDS.lifeWarningYears) {
        out.push({ metric: 'remaining life', value: r(a.remainingLife, 1), threshold: THRESHOLDS.lifeWarningYears, unit: 'years', basis: 'Remaining life per API 570 (configurable warning band)' });
      }
      break;
    case 'inspection_overdue':
      out.push({ metric: 'days past next inspection date', value: p.daysOverdue ?? 0, threshold: 0, unit: 'days', basis: 'Inspection interval = half remaining life (API 570)' });
      break;
  }
  const internal = r(a.internal.rate);
  if (internal > RATE_BANDS.moderate) {
    out.push({ metric: 'internal corrosion rate', value: internal, threshold: internal > RATE_BANDS.high ? RATE_BANDS.high : RATE_BANDS.moderate, unit: 'mm/yr', basis: `Severity band "${a.internalBand}" (industry-typical, configurable)` });
  }
  return out;
}

/** Structured payload of already-computed numbers for one alert. */
export function buildPayload(input: AnalystInput, readings: readonly Reading[], alert: Pick<Alert, 'reason' | 'severity' | 'params'>): AnalystPayload {
  const { asset, analysis: a, dose, dosing } = input;
  const latest = readings[readings.length - 1] ?? null;
  return {
    circuitId: asset.id,
    field: asset.field,
    alert: { reason: alert.reason, severity: alert.severity },
    thresholdsCrossed: thresholdsFor(alert, a),
    computed: {
      currentThicknessMm: a.current ? r(a.currentThickness) : null,
      tMinMm: r(a.tMin),
      marginMm: a.current ? r(a.margin) : null,
      originalThicknessMm: r(asset.originalThickness),
      internalRateMmYr: r(a.internal.rate),
      externalRateMmYr: r(a.external.rate),
      shortTermRateMmYr: a.shortTermRate === null ? null : r(a.shortTermRate),
      longTermRateMmYr: r(a.longTermRate),
      governingRateMmYr: r(a.governingRate),
      internalBand: a.internalBand,
      externalBand: a.externalBand,
      remainingLifeYr: Number.isFinite(a.remainingLife) ? r(a.remainingLife, 1) : null,
      nextInspectionDate: a.nextInspection ? a.nextInspection.slice(0, 10) : null,
      wallLossPct: r(a.immediate.wallLossFraction * 100, 0),
      failurePressureBar: r(a.immediate.failurePressureBar, 0),
      failurePressureToOperatingRatio: r(a.immediate.pressureRatio),
      inhibitor: dose && dosing ? {
        targetPpm: dosing.targetPpm,
        requiredLpd: r(dose.requiredLpd, 1),
        injectedLpd: r(dose.injectedLpd, 1),
        deficitLpd: r(dose.deficitLpd, 1),
        availabilityPct: r(dose.availability * 100, 0),
        modelInternalRateAtCurrentAvailabilityMmYr: r(a.inhibitedRate * dose.availability + a.uninhibitedRate * (1 - dose.availability)),
        modelInternalRateAtFullDosingMmYr: r(a.inhibitedRate),
      } : null,
    },
    fluid: { service: asset.service, waterCutPct: asset.waterCut, h2sPpm: asset.h2s, co2MolPct: asset.co2, temperatureC: asset.temp, operatingPressureBar: asset.pressure },
    environment: { soil: asset.soil, coatingGrade: latest?.coatingGrade ?? null, cpPotentialMv: latest?.cpReading ?? null },
    policy: { reinspectWithinDays: REINSPECT_POLICY_DAYS[alert.severity] },
  };
}

/* ---------- rule-based explanation (no model) ---------- */

const MECHANISM: Record<Mechanism, Record<AnalystLang, string>> = {
  co2: { en: 'CO₂ corrosion (API RP 571)', ar: 'تآكل ثاني أكسيد الكربون \u2066(API RP 571)\u2069' },
  co2_h2s: { en: 'CO₂ corrosion in sour service, H₂S-influenced (API RP 571)', ar: 'تآكل ثاني أكسيد الكربون في خدمة حامضية بتأثير كبريتيد الهيدروجين \u2066(API RP 571)\u2069' },
  soil: { en: 'Soil corrosion — external (API RP 571)', ar: 'تآكل التربة — خارجي \u2066(API RP 571)\u2069' },
};

const METRIC_AR: Record<string, string> = {
  'inhibitor injected': 'مانع التآكل المحقون',
  'inhibitor availability': 'إتاحة مانع التآكل',
  'short-term corrosion rate': 'معدل التآكل قصير المدى',
  'margin above t-min': 'الهامش فوق الحد الأدنى',
  'remaining life': 'العمر المتبقي',
  'days past next inspection date': 'أيام التأخر عن موعد الفحص',
  'internal corrosion rate': 'معدل التآكل الداخلي',
  'wall thickness': 'سماكة الجدار',
  'wall loss': 'فقد الجدار',
  'predicted failure pressure / operating pressure': 'ضغط الانهيار المتوقع ÷ ضغط التشغيل',
};
const UNIT_AR: Record<string, string> = { 'L/day': 'لتر/يوم', 'mm/yr': 'مم/سنة', mm: 'مم', years: 'سنة', days: 'يوم', '%': '%', ratio: '' };
/** Arabic count noun: 3–10 → أيام, otherwise يوماً. */
/** Arabic "years": whole numbers 3–10 take the plural (سنوات), others سنة. */
const yearsAr = (n: number | null) => (n === null ? 'سنة' : Number.isInteger(n) && n >= 3 && n <= 10 ? `${n} سنوات` : `${n} سنة`);
const daysAr = (n: number) => (n >= 3 && n <= 10 ? `${n} أيام` : `${n} يوماً`);

const fmtN = (n: number | string | null | undefined) => (n === null || n === undefined ? '—' : String(n));

export function ruleExplain(payload: AnalystPayload, mechanism: Mechanism, lang: AnalystLang): AnalystResult {
  const c = payload.computed;
  const th = payload.thresholdsCrossed[0];
  const days = payload.policy.reinspectWithinDays;
  const ar = lang === 'ar';
  const metric = th
    ? ar
      ? `${METRIC_AR[th.metric] ?? th.metric}: ${th.value} ${UNIT_AR[th.unit] ?? th.unit} مقابل الحد ${th.threshold} ${UNIT_AR[th.unit] ?? th.unit} — ${th.basis}`
      : `${th.metric} ${th.value} ${th.unit} vs threshold ${th.threshold} ${th.unit} — ${th.basis}`
    : ar ? 'لا توجد بيانات عن الحد المتجاوز.' : 'No threshold data provided.';
  const inh = c.inhibitor;
  let action: string;
  let why: string;
  switch (payload.alert.reason) {
    case 'immediate_condition':
      action = ar ? `حالة فورية: اعزل الخط أو خفّض ضغطه بانتظار تقييم هندسي، وأعد الفحص خلال ${daysAr(days)}.` : `Immediate condition: isolate or de-rate the line pending an engineering assessment; re-inspect within ${days} days.`;
      why = ar ? `السماكة ${fmtN(c.currentThicknessMm)} مم والحد الأدنى ${c.tMinMm} مم؛ فقد الجدار ${c.wallLossPct}% وضغط الانهيار ${c.failurePressureToOperatingRatio}× ضغط التشغيل.` : `Wall ${fmtN(c.currentThicknessMm)} mm against t-min ${c.tMinMm} mm; wall loss ${c.wallLossPct}%, failure pressure ${c.failurePressureToOperatingRatio}× operating.`;
      break;
    case 'dosing_stopped':
    case 'dosing_deficit':
      action = inh
        ? ar ? `أعد حقن مانع التآكل إلى ${inh.requiredLpd} لتر/يوم (أضف ${inh.deficitLpd} لتر/يوم)، وأعد الفحص خلال ${daysAr(days)}.` : `Restore inhibitor injection to ${inh.requiredLpd} L/day (add ${inh.deficitLpd} L/day) and re-inspect within ${days} days.`
        : ar ? 'بيانات الحقن غير متوفرة.' : 'Dosing data is missing.';
      why = inh
        ? ar ? `الإتاحة ${inh.availabilityPct}%؛ المعدل الداخلي المتوقع ${inh.modelInternalRateAtCurrentAvailabilityMmYr} مم/سنة مقابل ${inh.modelInternalRateAtFullDosingMmYr} عند الحقن الكامل.` : `Availability ${inh.availabilityPct}%; model internal rate ${inh.modelInternalRateAtCurrentAvailabilityMmYr} mm/yr vs ${inh.modelInternalRateAtFullDosingMmYr} at full dosing.`
        : ar ? 'بيانات الحقن غير متوفرة.' : 'Dosing data is missing.';
      break;
    case 'rate_spike':
      action = ar ? `تحقّق من القراءة ومن حقن مانع التآكل، وأعد الفحص خلال ${daysAr(days)}.` : `Verify the reading and the inhibitor injection; re-inspect within ${days} days.`;
      why = ar ? `المعدل قصير المدى ${fmtN(c.shortTermRateMmYr)} مم/سنة مقابل طويل المدى ${c.longTermRateMmYr} مم/سنة.` : `Short-term rate ${fmtN(c.shortTermRateMmYr)} mm/yr vs long-term ${c.longTermRateMmYr} mm/yr.`;
      break;
    case 'near_tmin':
      action = ar ? `خطّط للإصلاح أو الاستبدال قبل الحد الأدنى، وأعد الفحص خلال ${daysAr(days)}.` : `Plan repair or replacement before t-min; re-inspect within ${days} days.`;
      why = ar ? `الهامش ${fmtN(c.marginMm)} مم فوق الحد الأدنى ${c.tMinMm} مم؛ العمر المتبقي ${yearsAr(c.remainingLifeYr)}.` : `Margin ${fmtN(c.marginMm)} mm above t-min ${c.tMinMm} mm; remaining life ${fmtN(c.remainingLifeYr)} years.`;
      break;
    default:
      action = ar ? `افحص الدائرة الآن (خلال ${daysAr(days)}).` : `Inspect the circuit now (within ${days} days).`;
      why = ar ? `موعد الفحص كان ${fmtN(c.nextInspectionDate)}.` : `The inspection was due on ${fmtN(c.nextInspectionDate)}.`;
  }
  const missing = c.currentThicknessMm === null;
  return {
    triggeringMetric: metric,
    mechanism: MECHANISM[mechanism][lang],
    explanation: why,
    recommendedAction: action,
    confidence: missing ? 'low' : 'medium',
  };
}

/* ---------- demo analyst (simulated — no API key) ---------- */

const SOIL_AR: Record<string, string> = { sand: 'رملية', gravel: 'حصوية', sabkha: 'سبخة', marine: 'بحرية' };

/**
 * DEMO ONLY. Simulates the shape and tone of an AI analyst answer, composed in
 * the app from the same computed payload, so the feature can be tried without
 * an API key. Always labelled "simulated" in the UI. Uses only payload numbers.
 */
export function demoExplain(payload: AnalystPayload, mechanism: Mechanism, lang: AnalystLang): AnalystResult {
  const base = ruleExplain(payload, mechanism, lang);
  const c = payload.computed;
  const f = payload.fluid;
  const e = payload.environment;
  const ar = lang === 'ar';
  const [t1, t2] = payload.thresholdsCrossed;

  const metric = t1
    ? ar
      ? `${METRIC_AR[t1.metric] ?? t1.metric} = ${t1.value} ${UNIT_AR[t1.unit] ?? t1.unit} تجاوز الحد ${t1.threshold} ${UNIT_AR[t1.unit] ?? t1.unit}${t2 ? `؛ وكذلك ${METRIC_AR[t2.metric] ?? t2.metric} = ${t2.value} ${UNIT_AR[t2.unit] ?? t2.unit} مقابل ${t2.threshold}` : ''}.`
      : `${t1.metric} at ${t1.value} ${t1.unit} crossed the ${t1.threshold} ${t1.unit} limit (${t1.basis})${t2 ? `; ${t2.metric} ${t2.value} ${t2.unit} vs ${t2.threshold} ${t2.unit}` : ''}.`
    : base.triggeringMetric;

  const context = mechanism === 'soil'
    ? ar
      ? `طلاء بدرجة ${e.coatingGrade ?? '—'}، جهد حماية ${e.cpPotentialMv ?? '—'} mV، تربة ${SOIL_AR[e.soil] ?? e.soil}`
      : `coating grade ${e.coatingGrade ?? '—'}, CP ${e.cpPotentialMv ?? '—'} mV, ${e.soil} soil`
    : ar
      ? `نسبة الماء ${f.waterCutPct}%، CO₂ ${f.co2MolPct} mol%${f.service === 'sour' ? `، H₂S ${f.h2sPpm} ppm` : ''}، ${f.temperatureC} °C`
      : `water cut ${f.waterCutPct}%, CO₂ ${f.co2MolPct} mol%${f.service === 'sour' ? `, H₂S ${f.h2sPpm} ppm` : ''}, ${f.temperatureC} °C`;

  const inh = c.inhibitor;
  let why: string;
  switch (payload.alert.reason) {
    case 'dosing_stopped':
    case 'dosing_deficit':
      why = inh
        ? ar
          ? `انخفاض إتاحة مانع التآكل إلى ${inh.availabilityPct}% يترك السطح الداخلي مكشوفاً للسائل المسبب للتآكل؛ المعدل المتوقع ${inh.modelInternalRateAtCurrentAvailabilityMmYr} مم/سنة مقابل ${inh.modelInternalRateAtFullDosingMmYr} عند الحقن الكامل، والعمر المتبقي ${yearsAr(c.remainingLifeYr)}.`
          : `Inhibitor availability has fallen to ${inh.availabilityPct}%, leaving the internal surface exposed; the model rate is ${inh.modelInternalRateAtCurrentAvailabilityMmYr} mm/yr against ${inh.modelInternalRateAtFullDosingMmYr} at full dosing, with ${c.remainingLifeYr ?? '—'} years of remaining life.`
        : base.explanation;
      break;
    case 'rate_spike':
      why = ar
        ? `المعدل قصير المدى ${c.shortTermRateMmYr ?? '—'} مم/سنة يفوق طويل المدى ${c.longTermRateMmYr} مم/سنة، ما يشير إلى تغيّر حديث في ظروف التشغيل أو في الحماية بالمانع.`
        : `The short-term rate of ${c.shortTermRateMmYr ?? '—'} mm/yr is well above the long-term ${c.longTermRateMmYr} mm/yr, pointing to a recent change in operating conditions or inhibitor protection.`;
      break;
    case 'near_tmin':
      why = ar
        ? `بقي ${c.marginMm ?? '—'} مم فقط فوق الحد الأدنى ${c.tMinMm} مم؛ بالمعدل الحاكم ${c.governingRateMmYr} مم/سنة يصل الجدار إلى الحد الأدنى خلال ${yearsAr(c.remainingLifeYr)}.`
        : `Only ${c.marginMm ?? '—'} mm remains above t-min ${c.tMinMm} mm; at the governing ${c.governingRateMmYr} mm/yr the wall reaches t-min in ${c.remainingLifeYr ?? '—'} years.`;
      break;
    case 'immediate_condition':
      why = ar
        ? `الجدار ${c.currentThicknessMm ?? '—'} مم مقابل حد أدنى ${c.tMinMm} مم، وفقد الجدار ${c.wallLossPct}%؛ ضغط الانهيار المتوقع ${c.failurePressureBar} بار (${c.failurePressureToOperatingRatio}× ضغط التشغيل).`
        : `Wall at ${c.currentThicknessMm ?? '—'} mm against t-min ${c.tMinMm} mm with ${c.wallLossPct}% wall loss; predicted failure pressure ${c.failurePressureBar} bar (${c.failurePressureToOperatingRatio}× operating).`;
      break;
    default:
      why = base.explanation;
  }

  const complete = c.currentThicknessMm !== null && c.remainingLifeYr !== null;
  return {
    triggeringMetric: metric,
    mechanism: `${base.mechanism} — ${context}`,
    explanation: why,
    recommendedAction: base.recommendedAction,
    confidence: !complete ? 'low' : payload.alert.severity === 'critical' ? 'high' : 'medium',
  };
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(id); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
  });

/* ---------- model call ---------- */

export type ExplainNote = 'offline' | 'unavailable' | 'ungrounded' | 'invalid' | 'refused' | 'error' | null;

export interface ExplainOutcome {
  result: AnalystResult;
  /** llm = real model · demo = simulated in the app (no API key) · rules = basic rule-based. */
  source: 'llm' | 'demo' | 'rules';
  model: string | null;
  note: ExplainNote;
  payload: AnalystPayload;
}

export type ModelAnswer = { ok: true; result: AnalystResult; model: string | null } | { ok: false; note: Exclude<ExplainNote, null> };

/** One call to the analyst endpoint for a prepared payload, with output and grounding checks. */
export async function requestExplanation(
  payload: AnalystPayload,
  lang: AnalystLang,
  opts: { endpoint?: string; signal?: AbortSignal } = {},
): Promise<ModelAnswer> {
  try {
    const res = await fetch(opts.endpoint ?? '/api/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload, lang }),
      signal: opts.signal,
    });
    if (res.status === 503 || res.status === 404 || res.status === 405) return { ok: false, note: 'unavailable' };
    const body = (await res.json().catch(() => null)) as { result?: unknown; model?: unknown; error?: unknown } | null;
    if (!res.ok) return { ok: false, note: body?.error === 'refused' ? 'refused' : body?.error === 'ungrounded' ? 'ungrounded' : 'error' };
    const result = validateAnalystOutput(body?.result);
    if (!result) return { ok: false, note: 'invalid' };
    // Defence in depth: the server checks this too.
    if (ungroundedNumbers(result, payload).length) return { ok: false, note: 'ungrounded' };
    return { ok: true, result, model: typeof body?.model === 'string' ? body.model : null };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    return { ok: false, note: 'error' };
  }
}

/**
 * explainAlert(circuit, readings, computed): asks the model to explain an
 * alert from already-computed numbers; falls back to the rule-based
 * explanation whenever the model is unavailable, or its answer is invalid
 * or contains a number that is not in the payload.
 */
export async function explainAlert(
  circuit: Asset,
  readings: readonly Reading[],
  computed: Omit<AnalystInput, 'asset'> & { alert: Pick<Alert, 'reason' | 'severity' | 'params'> },
  opts: { lang: AnalystLang; online: boolean; endpoint?: string; signal?: AbortSignal; demoOnly?: boolean; demoDelayMs?: number },
): Promise<ExplainOutcome> {
  const payload = buildPayload({ asset: circuit, ...computed }, readings, computed.alert);
  const rules = (note: ExplainNote): ExplainOutcome => ({
    result: ruleExplain(payload, computed.analysis.mechanism, opts.lang), source: 'rules', model: null, note, payload,
  });
  const demo = async (): Promise<ExplainOutcome> => {
    await sleep(opts.demoDelayMs ?? 1100, opts.signal); // so the loading state reads like a real call
    return { result: demoExplain(payload, computed.analysis.mechanism, opts.lang), source: 'demo', model: null, note: null, payload };
  };
  if (!opts.online) return rules('offline');
  if (opts.demoOnly) return demo();
  const answer = await requestExplanation(payload, opts.lang, opts);
  if (answer.ok) return { result: answer.result, source: 'llm', model: answer.model, note: null, payload };
  // No API key (or no server): fall back to the clearly-labelled demo analyst.
  if (answer.note === 'unavailable' || answer.note === 'error') return demo();
  return rules(answer.note);
}
