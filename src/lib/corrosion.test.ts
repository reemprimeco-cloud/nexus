import { describe, expect, it } from 'vitest';
import {
  achievedPpm, analyzeCircuit, corrosionRate, dosingStatus, externalSeverityIndex, inspectionIntervalYears,
  internalShare, minimumThickness, nextInspectionDate, remainingLife, requiredDose, yearsBetween,
} from './corrosion';
import type { Asset, Reading } from '../types';

const asset: Asset = {
  id: 'T-1', field: 'Wafra', material: 'API 5L X52', smysMpa: 359, diameter: 323.9,
  originalThickness: 10, tMin: 5, service: 'sour', waterCut: 60, h2s: 5000, co2: 3,
  pressure: 60, temp: 60, soil: 'sand', installDate: '2016-01-01T00:00:00.000Z', lat: 0, lng: 0,
};
const reading = (id: string, date: string, thickness: number): Reading => ({
  id, assetId: 'T-1', date, thickness, coatingGrade: 'B', cpReading: -900,
  syncState: 'synced', lat: null, lng: null, accuracy: null, source: 'seed', technicianId: null,
});

describe('corrosion rate', () => {
  it('short-term = (prev − curr) / years', () => {
    expect(corrosionRate(8.0, 7.5, 2)).toBeCloseTo(0.25, 10);
  });
  it('long-term = (original − curr) / age', () => {
    expect(corrosionRate(10, 7, 12)).toBeCloseTo(0.25, 10);
  });
  it('never negative and safe for zero / negative intervals', () => {
    expect(corrosionRate(7, 7.2, 1)).toBe(0);
    expect(corrosionRate(8, 7, 0)).toBe(0);
    expect(corrosionRate(8, 7, -1)).toBe(0);
  });
  it('yearsBetween uses a 365.25-day year', () => {
    expect(yearsBetween('2024-01-01T00:00:00Z', '2025-01-01T00:00:00Z')).toBeCloseTo(366 / 365.25, 6);
  });
});

describe('remaining life and inspection interval', () => {
  it('remaining life = (current − t-min) / rate', () => {
    expect(remainingLife(6.8, 6.2, 0.2)).toBeCloseTo(3, 10);
  });
  it('is 0 at or below t-min and Infinity when not corroding', () => {
    expect(remainingLife(6.2, 6.2, 0.3)).toBe(0);
    expect(remainingLife(6.0, 6.2, 0.3)).toBe(0);
    expect(remainingLife(8, 6.2, 0)).toBe(Infinity);
  });
  it('next inspection = half of remaining life, capped at 10 years', () => {
    expect(inspectionIntervalYears(4)).toBe(2);
    expect(inspectionIntervalYears(60)).toBe(10);
    expect(inspectionIntervalYears(Infinity)).toBe(10);
    const next = nextInspectionDate('2026-01-01T00:00:00Z', 4);
    expect(yearsBetween('2026-01-01T00:00:00Z', next)).toBeCloseTo(2, 6);
  });
});

describe('minimum thickness (Barlow)', () => {
  it('t = P·D / (2·S·F·E)', () => {
    // 78.9 bar, 16" X52 → 6.20 mm
    expect(minimumThickness({ pressureBar: 78.9, diameterMm: 406.4, smysMpa: 359 })).toBeCloseTo(6.2, 1);
  });
  it('honours the structural floor', () => {
    expect(minimumThickness({ pressureBar: 10, diameterMm: 168.3, smysMpa: 241, structuralMinMm: 3 })).toBe(3);
  });
});

describe('inhibitor dosing', () => {
  it('dose (L/day) = flow × ppm × 0.001', () => {
    expect(requiredDose(2000, 25)).toBeCloseTo(50, 10);
    expect(requiredDose(0, 25)).toBe(0);
  });
  it('reports achieved concentration and the deficit to close', () => {
    expect(achievedPpm(30, 2000)).toBeCloseTo(15, 10);
    const d = dosingStatus(2000, 25, 30);
    expect(d.deficitLpd).toBeCloseTo(20, 10);
    expect(d.coverage).toBeCloseTo(0.6, 10);
    expect(dosingStatus(2000, 25, 70).deficitLpd).toBe(0);
  });
});

describe('internal / external attribution', () => {
  it('shares sum to the measured rate', () => {
    const a = analyzeCircuit(asset, [reading('1', '2025-01-01T00:00:00Z', 8), reading('2', '2026-01-01T00:00:00Z', 7.7)]);
    expect(a.internal.rate + a.external.rate).toBeCloseTo(a.governingRate, 10);
  });
  it('worse coating and lost CP shift wall loss to the external surface', () => {
    const good = internalShare(asset, { coatingGrade: 'A', cpReading: -950, soil: 'sand' });
    const bad = internalShare(asset, { coatingGrade: 'D', cpReading: -600, soil: 'sabkha' });
    expect(bad).toBeLessThan(good);
    expect(externalSeverityIndex({ coatingGrade: 'D', cpReading: -600, soil: 'sabkha' }))
      .toBeGreaterThan(externalSeverityIndex({ coatingGrade: 'A', cpReading: -950, soil: 'sand' }));
  });
});

describe('analyzeCircuit', () => {
  const history = [
    reading('1', '2024-01-01T00:00:00Z', 8.4),
    reading('2', '2025-01-01T00:00:00Z', 8.2),
    reading('3', '2026-01-01T00:00:00Z', 7.6),
  ];
  it('takes the worst of short-term and long-term (API 570)', () => {
    const a = analyzeCircuit(asset, history);
    expect(a.shortTermRate).toBeCloseTo(0.6, 2);
    expect(a.longTermRate).toBeCloseTo(0.24, 2);
    expect(a.governingRate).toBe(a.shortTermRate);
    expect(a.governingBasis).toBe('short');
    expect(a.remainingLife).toBeCloseTo((7.6 - 5) / 0.6, 1);
  });
  it('ignores a baseline that is too recent for a stable short-term rate', () => {
    const a = analyzeCircuit(asset, [...history, reading('4', '2026-01-20T00:00:00Z', 7.58)]);
    expect(a.baseline?.id).toBe('2');
    expect(a.currentThickness).toBe(7.58);
  });
  it('handles a circuit with no readings', () => {
    const a = analyzeCircuit(asset, []);
    expect(a.current).toBeNull();
    expect(a.shortTermRate).toBeNull();
    expect(a.nextInspection).toBeNull();
    expect(a.remainingLife).toBe(Infinity);
  });
});
