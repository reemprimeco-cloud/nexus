/**
 * AI Corrosion Analyst — contract shared by the browser and the server function.
 *
 * Compute-then-explain: every number in the payload was computed by
 * lib/corrosion.ts. The model only explains and recommends. Its answer is
 * rejected if it contains a number that is not in the payload.
 *
 * Pure module with no browser or Node APIs, so `api/explain.ts` can import it.
 */

/** System prompt for the AI analyst — verbatim, do not edit. */
export const SYSTEM_PROMPT = `You are a corrosion-integrity analyst assistant for oil & gas pipelines. You receive a JSON object of ALREADY-COMPUTED values for one pipe circuit (corrosion rates, remaining life, t-min, thickness, inhibitor dosing/availability, and the thresholds that were crossed). 

Rules:
- NEVER perform or redo any calculation. Use only the numbers given.
- If a value needed for your explanation is missing, state that it is missing and do not guess.
- Explain WHY the circuit triggered its alert, citing the exact metric and the threshold it crossed.
- Name the most likely damage mechanism using API RP 571 terminology, based only on the provided fluid/environment parameters.
- Give one concrete recommended action with the numbers provided (e.g. required dose, re-inspection interval).
- Return ONLY valid JSON with keys: triggeringMetric, mechanism, explanation, recommendedAction, confidence. 
- Keep explanation under 60 words. Be precise, not verbose. No marketing language.`;

export type AnalystLang = 'ar' | 'en';
export type Confidence = 'high' | 'medium' | 'low';

export interface ThresholdCrossed {
  metric: string;
  value: number;
  threshold: number;
  unit: string;
  /** Standard or rule the threshold comes from. */
  basis: string;
}

/** Everything the model may use. Only computed numbers — no raw readings to recompute from. */
export interface AnalystPayload {
  circuitId: string;
  field: 'Wafra' | 'Khafji';
  alert: { reason: string; severity: 'critical' | 'warning' };
  thresholdsCrossed: ThresholdCrossed[];
  computed: {
    currentThicknessMm: number | null;
    tMinMm: number;
    marginMm: number | null;
    originalThicknessMm: number;
    internalRateMmYr: number;
    externalRateMmYr: number;
    shortTermRateMmYr: number | null;
    longTermRateMmYr: number;
    governingRateMmYr: number;
    internalBand: string;
    externalBand: string;
    /** null = not corroding (no finite remaining life). */
    remainingLifeYr: number | null;
    nextInspectionDate: string | null;
    wallLossPct: number;
    failurePressureBar: number;
    failurePressureToOperatingRatio: number;
    inhibitor: null | {
      targetPpm: number;
      requiredLpd: number;
      injectedLpd: number;
      deficitLpd: number;
      availabilityPct: number;
      modelInternalRateAtCurrentAvailabilityMmYr: number;
      modelInternalRateAtFullDosingMmYr: number;
    };
  };
  fluid: { service: 'sour' | 'sweet'; waterCutPct: number; h2sPpm: number; co2MolPct: number; temperatureC: number; operatingPressureBar: number };
  environment: { soil: string; coatingGrade: string | null; cpPotentialMv: number | null };
  /** Re-inspection window the operator's policy sets for this severity. */
  policy: { reinspectWithinDays: number };
}

export interface AnalystResult {
  triggeringMetric: string;
  mechanism: string;
  explanation: string;
  recommendedAction: string;
  confidence: Confidence;
}

const MAX_FIELD = 700;

/** Checks the model's JSON shape. Returns null if anything is off. */
export function validateAnalystOutput(raw: unknown): AnalystResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const str = (k: string) => (typeof o[k] === 'string' && (o[k] as string).trim() && (o[k] as string).length <= MAX_FIELD ? (o[k] as string).trim() : null);
  const triggeringMetric = str('triggeringMetric');
  const mechanism = str('mechanism');
  const explanation = str('explanation');
  const recommendedAction = str('recommendedAction');
  const c = typeof o.confidence === 'string' ? o.confidence.toLowerCase().trim() : '';
  if (!triggeringMetric || !mechanism || !explanation || !recommendedAction) return null;
  if (c !== 'high' && c !== 'medium' && c !== 'low') return null;
  return { triggeringMetric, mechanism, explanation, recommendedAction, confidence: c };
}

/* ---------- grounding: every number in the answer must come from the payload ---------- */

/** Standard identifiers that may appear in citations (API RP 571, API 570/580, 49 CFR 192.933). */
const CITATION_NUMBERS = ['571', '570', '580', '49', '192', '933', '192.933'];

function collectNumbers(value: unknown, out: number[]): void {
  if (typeof value === 'number' && Number.isFinite(value)) out.push(value);
  // Numbers written inside the payload's own text (threshold bases, dates) are ours too.
  else if (typeof value === 'string') for (const m of value.match(/\d+(?:\.\d+)?/g) ?? []) out.push(Number(m));
  else if (Array.isArray(value)) value.forEach((v) => collectNumbers(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectNumbers(v, out));
}

const toLatinDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/٫/g, '.');

/**
 * Lists numbers in the answer that are not in the payload (at the precision
 * written). Circuit IDs, the payload's dates, chemical formulas and standard
 * numbers are ignored.
 */
export function ungroundedNumbers(result: AnalystResult, payload: AnalystPayload): string[] {
  const allowed: number[] = [];
  collectNumbers(payload, allowed);
  const text = toLatinDigits([result.triggeringMetric, result.mechanism, result.explanation, result.recommendedAction].join(' \n '))
    .replace(/\b[A-Z]{2}-\d{3}\b/g, ' ')
    .replace(/\b(?:CO|H|O|N)\s?2(?:\s?S)?\b|H2S|CO2|H₂S|CO₂/g, ' ')
    .replace(/\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?/g, (m) => (payload.computed.nextInspectionDate && payload.computed.nextInspectionDate.startsWith(m.slice(0, 10)) ? ' ' : m));
  const found = text.match(/\d+(?:[.,]\d+)?/g) ?? [];
  const bad: string[] = [];
  for (const raw of found) {
    const token = raw.replace(',', '.');
    if (CITATION_NUMBERS.includes(token)) continue;
    const n = Number(token);
    const decimals = token.includes('.') ? token.split('.')[1]!.length : 0;
    const f = 10 ** decimals;
    const ok = allowed.some((v) => Math.abs(Math.round(v * f) / f - n) < 1e-9 || Math.abs(Math.round(Math.abs(v) * f) / f - n) < 1e-9);
    if (!ok) bad.push(raw);
  }
  return bad;
}
