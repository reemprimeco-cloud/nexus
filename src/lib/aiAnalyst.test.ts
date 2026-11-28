import { describe, expect, it } from 'vitest';
import { generateSeed } from '../data/seed';
import { evaluateCircuit } from './alerts';
import { buildPayload, demoExplain, explainAlert, ruleExplain } from './aiAnalyst';
import { SYSTEM_PROMPT, ungroundedNumbers, validateAnalystOutput, type AnalystResult } from './analystContract';
import { analyzeCircuit, doseInput, dosingStatus } from './corrosion';

const seed = generateSeed();
const now = new Date('2026-11-27T09:00:00Z');
function scenario(id: string, reason: string) {
  const asset = seed.assets.find((a) => a.id === id)!;
  const readings = seed.readings.filter((r) => r.assetId === id).sort((a, b) => a.date.localeCompare(b.date));
  const analysis = analyzeCircuit(asset, readings);
  const dosing = seed.dosing.find((d) => d.assetId === id)!;
  const dose = dosingStatus(doseInput(dosing, asset.waterCut), dosing.injectedLpd);
  const alert = evaluateCircuit(analysis, dosing, now).find((a) => a.reason === reason)!;
  return { asset, readings, analysis, dosing, dose, alert, payload: buildPayload({ asset, analysis, dosing, dose }, readings, alert) };
}

describe('AI analyst — compute-then-explain', () => {
  it('uses the system prompt verbatim', () => {
    expect(SYSTEM_PROMPT.startsWith('You are a corrosion-integrity analyst assistant')).toBe(true);
    expect(SYSTEM_PROMPT).toContain('NEVER perform or redo any calculation.');
    expect(SYSTEM_PROMPT).toContain('Keep explanation under 60 words.');
  });
  it('payload carries computed numbers and the threshold that was crossed (WF-204, inhibitor stopped)', () => {
    const { payload } = scenario('WF-204', 'dosing_stopped');
    expect(payload.computed.internalRateMmYr).toBe(0.61);
    expect(payload.computed.remainingLifeYr).toBe(2.1);
    expect(payload.computed.inhibitor?.availabilityPct).toBe(0);
    expect(payload.thresholdsCrossed[0]).toMatchObject({ metric: 'inhibitor injected', value: 0, unit: 'L/day' });
    expect(payload.thresholdsCrossed.some((t) => t.metric === 'internal corrosion rate' && t.threshold === 0.5)).toBe(true);
    expect(payload.policy.reinspectWithinDays).toBe(7);
  });
  it('rule-based fallback fills all slots using only payload numbers', () => {
    const { payload, analysis } = scenario('WF-204', 'dosing_stopped');
    for (const lang of ['en', 'ar'] as const) {
      const r = ruleExplain(payload, analysis.mechanism, lang);
      expect(validateAnalystOutput(r)).not.toBeNull();
      expect(ungroundedNumbers(r, payload)).toEqual([]);
    }
    expect(ruleExplain(payload, analysis.mechanism, 'en').recommendedAction).toContain(String(payload.computed.inhibitor!.requiredLpd));
    expect(ruleExplain(payload, analysis.mechanism, 'en').mechanism).toContain('API RP 571');
  });
  it('rule-based output is grounded for every seeded alert type', () => {
    for (const [id, reason] of [['WF-118', 'near_tmin'], ['KF-309', 'rate_spike'], ['WF-143', 'inspection_overdue'], ['WF-112', 'dosing_deficit']] as const) {
      const { payload, analysis } = scenario(id, reason);
      expect(ungroundedNumbers(ruleExplain(payload, analysis.mechanism, 'en'), payload), `${id} ${reason}`).toEqual([]);
      expect(ungroundedNumbers(ruleExplain(payload, analysis.mechanism, 'ar'), payload), `${id} ${reason} ar`).toEqual([]);
    }
  });
  it('rejects an answer containing a number the engine did not compute', () => {
    const { payload } = scenario('WF-204', 'dosing_stopped');
    const good: AnalystResult = {
      triggeringMetric: 'Inhibitor injected 0 L/day vs required 150 L/day; internal rate 0.61 mm/yr exceeds the 0.5 mm/yr high band.',
      mechanism: 'CO₂ corrosion in sour service with H2S (API RP 571)',
      explanation: 'Availability 0% leaves the line uninhibited per 49 CFR 192.933-style tiering.',
      recommendedAction: 'Restore injection to 150 L/day and re-inspect WF-204 within 7 days.',
      confidence: 'high',
    };
    expect(ungroundedNumbers(good, payload)).toEqual([]);
    expect(ungroundedNumbers({ ...good, recommendedAction: 'Raise injection to 175 L/day within 3 days.' }, payload)).toEqual(['175', '3']);
    expect(ungroundedNumbers({ ...good, explanation: 'Rate is ٠٫٧٢ mm/yr.' }, payload)).toEqual(['0.72']);
  });
  it('validates the output shape', () => {
    expect(validateAnalystOutput({ triggeringMetric: 'a', mechanism: 'b', explanation: 'c', recommendedAction: 'd', confidence: 'High' })?.confidence).toBe('high');
    expect(validateAnalystOutput({ triggeringMetric: 'a', mechanism: 'b', explanation: 'c', recommendedAction: '', confidence: 'high' })).toBeNull();
    expect(validateAnalystOutput({ triggeringMetric: 'a', mechanism: 'b', explanation: 'c', recommendedAction: 'd', confidence: 'certain' })).toBeNull();
    expect(validateAnalystOutput('not json')).toBeNull();
  });

  it('demo analyst fills every slot and uses only payload numbers, in both languages', () => {
    for (const [id, reason] of [['WF-204', 'dosing_stopped'], ['WF-118', 'near_tmin'], ['KF-309', 'rate_spike'], ['WF-143', 'inspection_overdue'], ['WF-112', 'dosing_deficit']] as const) {
      const { payload, analysis } = scenario(id, reason);
      for (const lang of ['en', 'ar'] as const) {
        const r = demoExplain(payload, analysis.mechanism, lang);
        expect(validateAnalystOutput(r), `${id} ${lang}`).not.toBeNull();
        expect(ungroundedNumbers(r, payload), `${id} ${lang}`).toEqual([]);
      }
    }
  });
  it('explainAlert falls back to the labelled demo when the server has no key (503)', async () => {
    const s = scenario('WF-204', 'dosing_stopped');
    const real = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'not_configured' }), { status: 503 })) as typeof fetch;
    try {
      const out = await explainAlert(s.asset, s.readings, { analysis: s.analysis, dosing: s.dosing, dose: s.dose, alert: s.alert }, { lang: 'en', online: true, demoDelayMs: 0 });
      expect(out.source).toBe('demo');
      expect(out.model).toBeNull();
      const off = await explainAlert(s.asset, s.readings, { analysis: s.analysis, dosing: s.dosing, dose: s.dose, alert: s.alert }, { lang: 'en', online: false });
      expect(off.source).toBe('rules');
      expect(off.note).toBe('offline');
    } finally {
      globalThis.fetch = real;
    }
  });
});
