import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateSeed } from '../data/seed';
import { evaluateCircuit, statusFromAlerts } from '../lib/alerts';
import { analyzeCircuit, doseInput, dosingStatus } from '../lib/corrosion';
import { emergencyReport, weeklyReport, type ReportCircuit } from '../lib/reports';
import { renderEmergencyPdf, renderWeeklyPdf } from './reportPdf';

declare const process: { env: Record<string, string | undefined> };

const seed = generateSeed();
const now = new Date('2026-11-27T09:00:00Z');
const circuits: ReportCircuit[] = seed.assets.map((asset) => {
  const readings = seed.readings.filter((r) => r.assetId === asset.id).sort((a, b) => a.date.localeCompare(b.date));
  const analysis = analyzeCircuit(asset, readings);
  const dosing = seed.dosing.find((d) => d.assetId === asset.id);
  const dose = dosing ? dosingStatus(doseInput(dosing, asset.waterCut), dosing.injectedLpd) : null;
  const alerts = evaluateCircuit(analysis, dosing, now).map((a) => ({ ...a, createdAt: now.toISOString() }));
  return { asset, analysis, dosing, dose, readings, alerts, status: statusFromAlerts(alerts) };
});
const assets = {
  fontRegularB64: readFileSync('src/assets/fonts/plex-arabic-400.ttf').toString('base64'),
  fontBoldB64: readFileSync('src/assets/fonts/plex-arabic-700.ttf').toString('base64'),
  logoDataUrl: `data:image/png;base64,${readFileSync('src/assets/kgoc-logo.png').toString('base64')}`,
};
const head = (b: Uint8Array) => String.fromCharCode(...b.slice(0, 5));

describe('PDF reports render from data (offline, no DOM)', () => {
  it('weekly report: multi-page, numbered', () => {
    const pdf = renderWeeklyPdf(weeklyReport(circuits, now), { type: 'weekly', docNumber: 'KGOC-COR-WR-2026-001', issuedAt: now.toISOString(), preparedBy: 'Manager (200001)' }, null, assets);
    expect(head(pdf.bytes)).toBe('%PDF-');
    expect(pdf.pages).toBeGreaterThan(3);
    if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}/weekly.pdf`, pdf.bytes);
  });
  it('emergency report', () => {
    const c = circuits.find((x) => x.asset.id === 'WF-204')!;
    const pdf = renderEmergencyPdf(emergencyReport(c, '2026-11-27T08:00:00Z', now), { type: 'emergency', docNumber: 'KGOC-COR-EMG-2026-001', issuedAt: now.toISOString(), preparedBy: 'Manager (200001)' }, null, assets);
    expect(head(pdf.bytes)).toBe('%PDF-');
    expect(pdf.pages).toBeGreaterThanOrEqual(1);
    if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}/emergency.pdf`, pdf.bytes);
  });
});
