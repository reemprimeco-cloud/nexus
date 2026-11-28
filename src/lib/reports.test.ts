import { describe, expect, it } from 'vitest';
import { generateSeed } from '../data/seed';
import { evaluateCircuit, statusFromAlerts } from './alerts';
import { analyzeCircuit, doseInput, dosingStatus } from './corrosion';
import { emergencyReport, formatDocNumber, nextDocNumber, nextWeeklyReportDay, weeklyReport, type ReportCircuit } from './reports';

const seed = generateSeed();
const now = new Date('2026-11-27T09:00:00Z'); // Friday in Kuwait
const circuits: ReportCircuit[] = seed.assets.map((asset) => {
  const readings = seed.readings.filter((r) => r.assetId === asset.id).sort((a, b) => a.date.localeCompare(b.date));
  const analysis = analyzeCircuit(asset, readings);
  const dosing = seed.dosing.find((d) => d.assetId === asset.id);
  const dose = dosing ? dosingStatus(doseInput(dosing, asset.waterCut), dosing.injectedLpd) : null;
  const alerts = evaluateCircuit(analysis, dosing, now).map((a) => ({ ...a, createdAt: now.toISOString() }));
  return { asset, analysis, dosing, dose, readings, alerts, status: statusFromAlerts(alerts) };
});

describe('report numbering', () => {
  it('formats KGOC-COR-WR-YYYY-NNN / KGOC-COR-EMG-YYYY-NNN', () => {
    expect(formatDocNumber('weekly', 2026, 7)).toBe('KGOC-COR-WR-2026-007');
    expect(formatDocNumber('emergency', 2026, 12)).toBe('KGOC-COR-EMG-2026-012');
  });
  it('continues each type sequence per year', () => {
    const existing = [{ docNumber: 'KGOC-COR-WR-2026-001' }, { docNumber: 'KGOC-COR-WR-2026-002' }, { docNumber: 'KGOC-COR-EMG-2026-001' }, { docNumber: 'KGOC-COR-WR-2025-040' }];
    expect(nextDocNumber(existing, 'weekly', now)).toBe('KGOC-COR-WR-2026-003');
    expect(nextDocNumber(existing, 'emergency', now)).toBe('KGOC-COR-EMG-2026-002');
    expect(nextDocNumber(existing, 'weekly', new Date('2027-01-01T00:00:00Z'))).toBe('KGOC-COR-WR-2027-001'); // 03:00 Kuwait, new year
  });
  it('next weekly report is on Thursday', () => {
    expect(nextWeeklyReportDay(now)).toBe('2026-12-03'); // Friday → next Thursday
    expect(nextWeeklyReportDay(new Date('2026-11-26T09:00:00Z'))).toBe('2026-11-26'); // Thursday → today
  });
});

describe('weekly report contents', () => {
  const report = weeklyReport(circuits, now);
  it('covers every circuit with counts matching the dashboard', () => {
    expect(report.counts).toEqual({ total: 148, critical: 4, warning: 17, healthy: 127 });
    expect(report.circuits).toHaveLength(148);
    expect(report.circuits[0]!.status).toBe('critical');
  });
  it('names the controlling (worst) circuit and recommends from computed numbers only', () => {
    const life = Math.min(...circuits.map((c) => c.analysis.remainingLife));
    expect(report.controlling?.analysis.remainingLife).toBe(life);
    expect(report.alerts.length).toBe(circuits.reduce((s, c) => s + c.alerts.length, 0));
    expect(report.alerts[0]!.severity).toBe('critical');
    expect(report.alerts.every((a) => a.recommendation.length > 0)).toBe(true);
  });
});

describe('emergency report contents', () => {
  it('carries the circuit, event time and prioritised alerts', () => {
    const c = circuits.find((x) => x.asset.id === 'WF-204')!;
    const e = emergencyReport(c, '2026-11-27T08:00:00Z', now);
    expect(e.eventAt).toBe('2026-11-27T08:00:00Z');
    expect(e.alerts[0]!.reason).toBe('dosing_stopped');
    expect(e.alerts[0]!.recommendation).toMatch(/Restore inhibitor injection to \d/);
  });
});
