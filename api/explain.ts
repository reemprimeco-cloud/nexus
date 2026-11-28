/**
 * POST /api/explain — Vercel Function for the AI Corrosion Analyst.
 *
 * The browser never sees the API key: it lives in the ANTHROPIC_API_KEY
 * environment variable of the Vercel project. Without it this endpoint
 * answers 503 and the app uses its rule-based explanation.
 *
 * Abuse limits: the request must match the computed-payload schema exactly
 * (numbers and short enumerated strings only), so this cannot be used as a
 * general chat proxy; output is capped; and the answer is rejected if it
 * contains any number that is not in the payload.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import * as z from 'zod/v4';
import { SYSTEM_PROMPT, ungroundedNumbers, validateAnalystOutput, type AnalystPayload } from '../src/lib/analystContract.js';

declare const process: { env: Record<string, string | undefined> };

const MODEL = 'claude-opus-5-5';

const num = z.number().finite().min(-1e6).max(1e7);
const label = z.string().max(160);
const PayloadSchema = z.object({
  circuitId: z.string().regex(/^[A-Z]{2}-\d{3}$/),
  field: z.enum(['Wafra', 'Khafji']),
  alert: z.object({
    reason: z.enum(['immediate_condition', 'dosing_stopped', 'near_tmin', 'rate_spike', 'inspection_overdue', 'dosing_deficit']),
    severity: z.enum(['critical', 'warning']),
  }).strict(),
  thresholdsCrossed: z.array(z.object({ metric: label, value: num, threshold: num, unit: z.string().max(16), basis: label }).strict()).max(6),
  computed: z.object({
    currentThicknessMm: num.nullable(), tMinMm: num, marginMm: num.nullable(), originalThicknessMm: num,
    internalRateMmYr: num, externalRateMmYr: num, shortTermRateMmYr: num.nullable(), longTermRateMmYr: num, governingRateMmYr: num,
    internalBand: z.enum(['low', 'moderate', 'high', 'severe']), externalBand: z.enum(['low', 'moderate', 'high', 'severe']),
    remainingLifeYr: num.nullable(), nextInspectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    wallLossPct: num, failurePressureBar: num, failurePressureToOperatingRatio: num,
    inhibitor: z.object({
      targetPpm: num, requiredLpd: num, injectedLpd: num, deficitLpd: num, availabilityPct: num,
      modelInternalRateAtCurrentAvailabilityMmYr: num, modelInternalRateAtFullDosingMmYr: num,
    }).strict().nullable(),
  }).strict(),
  fluid: z.object({ service: z.enum(['sour', 'sweet']), waterCutPct: num, h2sPpm: num, co2MolPct: num, temperatureC: num, operatingPressureBar: num }).strict(),
  environment: z.object({ soil: z.enum(['sand', 'gravel', 'sabkha', 'marine']), coatingGrade: z.enum(['A', 'B', 'C', 'D']).nullable(), cpPotentialMv: num.nullable() }).strict(),
  policy: z.object({ reinspectWithinDays: z.number().int().min(1).max(365) }).strict(),
}).strict();

const RequestSchema = z.object({ payload: PayloadSchema, lang: z.enum(['ar', 'en']) }).strict();

const OutputSchema = z.object({
  triggeringMetric: z.string(),
  mechanism: z.string(),
  explanation: z.string(),
  recommendedAction: z.string(),
  confidence: z.enum(['high', 'medium', 'low']),
});

// Best-effort per-instance limit (a shared store would be Phase 2).
const hits = new Map<string, number[]>();
function limited(key: string, perMinute = 20): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > perMinute;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export async function POST(request: Request): Promise<Response> {
  // Same-origin only: the app calls this from its own pages.
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  if (origin && host && new URL(origin).host !== host) return json(403, { error: 'forbidden' });
  if (limited(request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon')) return json(429, { error: 'rate_limited' });

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return json(503, { error: 'not_configured' });

  const raw = await request.text();
  if (raw.length > 8_000) return json(413, { error: 'too_large' });
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(raw);
  } catch {
    return json(400, { error: 'bad_json' });
  }
  const req = RequestSchema.safeParse(parsedBody);
  if (!req.success) return json(400, { error: 'bad_payload' });
  const payload = req.data.payload as AnalystPayload;

  // The prompt is rebuilt from validated fields only.
  const languageLine = req.data.lang === 'ar'
    ? 'Write the four text fields in Modern Standard Arabic. Use Western digits (0-9) for numbers. Keep standard names (API RP 571, API 570, 49 CFR 192.933) in English.'
    : 'Write the four text fields in English.';
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: 45_000 });
  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 4096,
      // Re-run on a fallback model if a safety classifier declines.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      // Sampling parameters (temperature) are not accepted by this model; low
      // effort keeps the answer short and consistent.
      output_config: { effort: 'low', format: betaZodOutputFormat(OutputSchema) },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: `${languageLine}\n\nCircuit data (already computed — do not recalculate):\n${JSON.stringify(payload)}` }],
    });
    if (response.stop_reason === 'refusal') return json(502, { error: 'refused' });
    const result = validateAnalystOutput(response.parsed_output);
    if (!result) return json(502, { error: 'invalid_output' });
    const unknown = ungroundedNumbers(result, payload);
    if (unknown.length) return json(422, { error: 'ungrounded', unknownNumbers: unknown });
    return json(200, { result, model: response.model });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json(503, { error: 'busy' });
    if (e instanceof Anthropic.AuthenticationError) return json(503, { error: 'not_configured' });
    if (e instanceof Anthropic.APIError) return json(502, { error: 'upstream', status: e.status });
    return json(502, { error: 'upstream' });
  }
}
