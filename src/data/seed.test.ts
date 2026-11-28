import { describe, expect, it } from 'vitest';
import { generateSeed } from './seed';
import { isOnShift, SHIFTS } from '../lib/shift';
import { analyzeCircuit } from '../lib/corrosion';
import { evaluateCircuit, statusFromAlerts } from '../lib/alerts';

const seed = generateSeed();
const now = new Date('2026-11-27T09:00:00Z');
const view = (id: string) => {
  const asset = seed.assets.find((a) => a.id === id)!;
  const analysis = analyzeCircuit(asset, seed.readings.filter((r) => r.assetId === id));
  const alerts = evaluateCircuit(analysis, seed.dosing.find((d) => d.assetId === id), now);
  return { asset, analysis, alerts, status: statusFromAlerts(alerts) };
};

describe('synthetic seed', () => {
  it('has 148 circuits across Wafra and Khafji with 5 readings each (2022–2026)', () => {
    expect(seed.assets).toHaveLength(148);
    expect(new Set(seed.assets.map((a) => a.id)).size).toBe(148);
    expect(seed.assets.filter((a) => a.field === 'Wafra')).toHaveLength(110);
    expect(seed.assets.filter((a) => a.field === 'Khafji')).toHaveLength(38);
    expect(seed.readings.filter((r) => r.source === 'seed')).toHaveLength(148 * 5);
    expect(seed.dosing).toHaveLength(148);
    for (const a of seed.assets) {
      const rs = seed.readings.filter((r) => r.assetId === a.id && r.source === 'seed');
      expect(rs).toHaveLength(5);
      expect(rs[0]!.date.slice(0, 4)).toBe('2022');
      expect(a.originalThickness).toBeGreaterThan(rs[0]!.thickness);
      expect(rs[4]!.thickness).toBeGreaterThan(a.tMin);
    }
  });
  it('includes dummy field readings: three healthy and three warning circuits', () => {
    const field = seed.readings.filter((r) => r.id.endsWith('-field-1'));
    expect(field).toHaveLength(6);
    expect(field.filter((r) => r.syncState === 'pending')).toHaveLength(2);
    const statuses = field.map((r) => view(r.assetId).status).sort();
    expect(statuses).toEqual(['healthy', 'healthy', 'healthy', 'warning', 'warning', 'warning']);
    for (const r of field) expect(r.lat).not.toBeNull();
  });
  it('has six technicians with November readings that do not change any circuit status', () => {
    expect(seed.technicians).toHaveLength(11);
    expect(seed.technicians.filter((t) => !t.active)).toHaveLength(1);
    const field = seed.readings.filter((r) => r.source === 'field');
    expect(field.every((r) => r.technicianId !== null)).toBe(true);
    const byTech = (id: string) => field.filter((r) => r.technicianId === id).length;
    expect(seed.technicians.map((t) => byTech(t.id))).toEqual([22, 27, 14, 7, 10, 3, 6, 12, 8, 8, 3]);
    // technicians stay in their own field and only take one reading per circuit
    for (const r of field.filter((x) => !x.id.endsWith('-field-1'))) {
      const tech = seed.technicians.find((t) => t.id === r.technicianId)!;
      expect(seed.assets.find((a) => a.id === r.assetId)!.field).toBe(tech.field);
      expect(view(r.assetId).status).toBe('healthy');
    }
    expect(new Set(field.map((r) => r.assetId)).size).toBe(field.length);
  });
  it('keeps at least two active technicians on shift at every hour of the week', () => {
    const active = seed.technicians.filter((t) => t.active);
    const start = Date.parse('2026-11-22T00:00:00Z'); // a full Kuwait week, Sunday onwards
    for (let m = 0; m < 7 * 24 * 60; m += 15) {
      const now = new Date(start + m * 60_000);
      const on = active.filter((t) => isOnShift(SHIFTS[t.shiftId], now)).length;
      expect(on, now.toISOString()).toBeGreaterThanOrEqual(2);
    }
  });
  it('has no immediate-action condition in the synthetic set (emergency reports fire only on new data)', () => {
    for (const a of seed.assets) expect(view(a.id).analysis.immediate.immediate, a.id).toBe(false);
  });
  it('is deterministic', () => {
    expect(generateSeed()).toEqual(seed);
  });
  it('WF-204: inhibitor stopped, internal 0.61 mm/yr, 2.1 yr remaining', () => {
    const v = view('WF-204');
    expect(v.analysis.internal.rate.toFixed(2)).toBe('0.61');
    expect(v.analysis.remainingLife.toFixed(1)).toBe('2.1');
    expect(v.alerts.map((a) => a.reason)).toContain('dosing_stopped');
    expect(v.status).toBe('critical');
  });
  it('WF-118: 6.8 mm against a 6.2 mm t-min', () => {
    const v = view('WF-118');
    expect(v.asset.tMin).toBe(6.2);
    expect(v.analysis.currentThickness).toBe(6.8);
    expect(v.status).toBe('critical');
  });
  it('contains spikes, overdue inspections and near-perfect pipes', () => {
    for (const id of ['WF-131', 'WF-176', 'KF-309']) expect(view(id).alerts.map((a) => a.reason)).toContain('rate_spike');
    for (const id of ['WF-143', 'KF-322']) expect(view(id).alerts.map((a) => a.reason)).toContain('inspection_overdue');
    const all = seed.assets.map((a) => view(a.id));
    expect(all.filter((v) => v.status === 'healthy' && v.analysis.remainingLife >= 15).length).toBeGreaterThan(20);
    const count = (s: string) => all.filter((v) => v.status === s).length;
    console.log('status mix', { critical: count('critical'), warning: count('warning'), healthy: count('healthy') });
    expect(count('critical')).toBeGreaterThanOrEqual(3);
    expect(count('critical')).toBeLessThanOrEqual(8);
    expect(count('warning')).toBeGreaterThanOrEqual(10);
    expect(count('warning')).toBeLessThanOrEqual(25);
  });
});
