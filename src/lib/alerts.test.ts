import { describe, expect, it } from 'vitest';
import { evaluateCircuit, prioritize, statusFromAlerts } from './alerts';
import { analyzeCircuit } from './corrosion';
import type { Asset, Dosing, Reading } from '../types';

const asset: Asset = {
  id: 'T-1', field: 'Wafra', material: 'API 5L X52', smysMpa: 359, diameter: 323.9,
  originalThickness: 10, tMin: 5, service: 'sweet', waterCut: 40, h2s: 10, co2: 2,
  pressure: 60, temp: 55, soil: 'sand', installDate: '2016-01-01T00:00:00.000Z', lat: 0, lng: 0,
};
const reading = (id: string, date: string, thickness: number): Reading => ({
  id, assetId: 'T-1', date, thickness, coatingGrade: 'B', cpReading: -900,
  syncState: 'synced', lat: null, lng: null, accuracy: null, source: 'seed', technicianId: null,
});
const okDosing: Dosing = { assetId: 'T-1', flowRate: 2000, flowUnit: 'm3d', targetPpm: 25, ppmBasis: 'total', activeFraction: 1, injectedLpd: 50 };
const now = new Date('2026-03-01T00:00:00Z');
const healthy = [reading('1', '2025-01-01T00:00:00Z', 8.6), reading('2', '2026-01-01T00:00:00Z', 8.5)];
const reasons = (rs: Reading[], d: Dosing = okDosing, at = now, a: Asset = asset) =>
  evaluateCircuit(analyzeCircuit(a, rs), d, at).map((x) => `${x.reason}:${x.severity}`);

describe('early-warning thresholds', () => {
  it('raises nothing for a healthy circuit', () => {
    expect(reasons(healthy)).toEqual([]);
  });
  it('inhibitor stopped → critical; under 80 % of required → warning', () => {
    expect(reasons(healthy, { ...okDosing, injectedLpd: 0 })).toEqual(['dosing_stopped:critical']);
    expect(reasons(healthy, { ...okDosing, injectedLpd: 39 })).toEqual(['dosing_deficit:warning']);
    expect(reasons(healthy, { ...okDosing, injectedLpd: 41 })).toEqual([]);
  });
  it('flags a rate spike when short-term ≥ 2× long-term', () => {
    const spike = [reading('1', '2025-01-01T00:00:00Z', 8.9), reading('2', '2026-01-01T00:00:00Z', 8.5)];
    expect(reasons(spike)).toContain('rate_spike:warning');
    const severe = [reading('1', '2025-01-01T00:00:00Z', 9.3), reading('2', '2026-01-01T00:00:00Z', 8.7)];
    expect(reasons(severe)).toContain('rate_spike:critical');
  });
  it('warns before t-min: margin ≤ 20 % warning, ≤ 10 % critical', () => {
    const warn = [reading('1', '2025-01-01T00:00:00Z', 6.0), reading('2', '2026-01-01T00:00:00Z', 5.9)];
    // slow long-term loss, so only the 18 % margin trips the rule
    expect(reasons(warn, okDosing, now, { ...asset, originalThickness: 6.5 })).toContain('near_tmin:warning');
    const crit = [reading('1', '2025-01-01T00:00:00Z', 5.6), reading('2', '2026-01-01T00:00:00Z', 5.45)];
    expect(reasons(crit)).toContain('near_tmin:critical');
  });
  it('flags an overdue inspection', () => {
    const old = [reading('1', '2020-01-01T00:00:00Z', 6.4), reading('2', '2021-01-01T00:00:00Z', 6.2)];
    // remaining life ≈ 3.2 yr → due ≈ mid-2022 → overdue well over a year by 2026
    expect(reasons(old)).toContain('inspection_overdue:critical');
  });
  it('a new reading flips the circuit live', () => {
    expect(statusFromAlerts(evaluateCircuit(analyzeCircuit(asset, healthy), okDosing, now))).toBe('healthy');
    const after = [...healthy, reading('3', '2026-02-28T00:00:00Z', 5.4)];
    expect(statusFromAlerts(evaluateCircuit(analyzeCircuit(asset, after), okDosing, now))).toBe('critical');
  });
  it('prioritises critical before warning', () => {
    const sorted = prioritize([
      { severity: 'warning', reason: 'dosing_deficit', assetId: 'A' },
      { severity: 'critical', reason: 'near_tmin', assetId: 'B' },
      { severity: 'critical', reason: 'dosing_stopped', assetId: 'C' },
    ] as const);
    expect(sorted.map((a) => a.assetId)).toEqual(['C', 'B', 'A']);
  });
});
