/**
 * Official reports (supporting capability: export layer over Feature 2 alerts
 * and the dashboard). Generated on the device, stored as immutable records.
 */
import { repo } from '../data';
import { evaluateCircuit, statusFromAlerts } from '../lib/alerts';
import { analyzeCircuit, doseInput, dosingStatus, sortReadings } from '../lib/corrosion';
import { emergencyKey, emergencyReport, nextDocNumber, weeklyReport, type ReportCircuit } from '../lib/reports';
import type { ReportRecord, ReportTrigger, ReportType } from '../types';

/** Builds report inputs straight from the store (no UI state needed). */
export async function loadReportCircuits(now: Date = new Date()): Promise<ReportCircuit[]> {
  const [assets, readings, dosing, stored] = await Promise.all([repo.listAssets(), repo.listReadings(), repo.listDosing(), repo.listAlerts()]);
  const createdAt = new Map(stored.map((a) => [a.id, a.createdAt]));
  return assets.map((asset) => {
    const rs = sortReadings(readings.filter((r) => r.assetId === asset.id));
    const analysis = analyzeCircuit(asset, rs);
    const d = dosing.find((x) => x.assetId === asset.id);
    const dose = d ? dosingStatus(doseInput(d, asset.waterCut), d.injectedLpd) : null;
    const alerts = evaluateCircuit(analysis, d, now).map((a) => ({ ...a, createdAt: createdAt.get(a.id) ?? now.toISOString() }));
    return { asset, analysis, dosing: d, dose, readings: rs, alerts, status: statusFromAlerts(alerts) };
  });
}

/* ---------- charts → PNG (canvas, offline) ---------- */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  return ctx ? [c, ctx] : null;
}

const STATUS_COLOR = { critical: '#C62828', warning: '#B9770A', healthy: '#1D7A52' } as const;

/** Horizontal bars: the 10 circuits with the shortest remaining life. */
function weeklyChart(circuits: ReportCircuit[]): string | null {
  const made = canvas(1820, 550);
  if (!made) return null;
  const [c, x] = made;
  const rows = [...circuits].sort((a, b) => a.analysis.remainingLife - b.analysis.remainingLife).slice(0, 10);
  const max = Math.max(10, ...rows.map((r) => Math.min(30, r.analysis.remainingLife)));
  const left = 170, right = 60, top = 70, rowH = 44;
  const scale = (c.width - left - right) / max;
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#0B1220';
  x.font = 'bold 30px sans-serif';
  x.fillText('Remaining life — 10 shortest circuits (years)', left, 42);
  x.strokeStyle = '#D6DCEC';
  x.fillStyle = '#54607A';
  x.font = '22px sans-serif';
  for (let v = 0; v <= max; v += max > 20 ? 5 : 2) {
    const px = left + v * scale;
    x.beginPath(); x.moveTo(px, top - 8); x.lineTo(px, top + rows.length * rowH); x.stroke();
    x.fillText(String(v), px - 6, top + rows.length * rowH + 28);
  }
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    const v = Math.min(max, r.analysis.remainingLife);
    x.fillStyle = STATUS_COLOR[r.status];
    x.fillRect(left, y + 8, v * scale, rowH - 16);
    x.fillStyle = '#0B1220';
    x.font = 'bold 24px sans-serif';
    x.fillText(r.asset.id, 20, y + rowH / 2 + 8);
    x.font = '22px sans-serif';
    x.fillText(r.analysis.remainingLife > 50 ? '>50' : r.analysis.remainingLife.toFixed(1), left + v * scale + 10, y + rowH / 2 + 8);
  });
  return c.toDataURL('image/png');
}

/** Wall-thickness history with the t-min line. */
function trendChart(cir: ReportCircuit): string | null {
  const made = canvas(1820, 550);
  if (!made || cir.readings.length < 2) return null;
  const [c, x] = made;
  const pts = cir.readings.map((r) => ({ t: new Date(r.date).getTime(), v: r.thickness }));
  const lo = Math.min(cir.asset.tMin, ...pts.map((p) => p.v)) - 0.5;
  const hi = Math.max(...pts.map((p) => p.v)) + 0.5;
  const t0 = pts[0]!.t, t1 = pts[pts.length - 1]!.t;
  const L = 110, R = 50, T = 70, B = 70;
  const px = (t: number) => L + ((t - t0) / Math.max(1, t1 - t0)) * (c.width - L - R);
  const py = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (c.height - T - B);
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#0B1220'; x.font = 'bold 30px sans-serif';
  x.fillText(`Wall-thickness trend — ${cir.asset.id} (mm)`, L, 42);
  x.strokeStyle = '#D6DCEC'; x.fillStyle = '#54607A'; x.font = '22px sans-serif';
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) * i) / 4;
    x.beginPath(); x.moveTo(L, py(v)); x.lineTo(c.width - R, py(v)); x.stroke();
    x.fillText(v.toFixed(1), 30, py(v) + 8);
  }
  x.strokeStyle = '#C62828'; x.setLineDash([14, 10]); x.lineWidth = 3;
  x.beginPath(); x.moveTo(L, py(cir.asset.tMin)); x.lineTo(c.width - R, py(cir.asset.tMin)); x.stroke();
  x.setLineDash([]); x.fillStyle = '#C62828'; x.fillText(`t-min ${cir.asset.tMin}`, c.width - R - 150, py(cir.asset.tMin) - 10);
  x.strokeStyle = '#7C3AED'; x.lineWidth = 5; x.beginPath();
  pts.forEach((p, i) => (i ? x.lineTo(px(p.t), py(p.v)) : x.moveTo(px(p.t), py(p.v))));
  x.stroke();
  x.fillStyle = '#0B1220';
  for (const p of pts) {
    x.beginPath(); x.arc(px(p.t), py(p.v), 8, 0, Math.PI * 2); x.fill();
    x.fillText(new Date(p.t).toISOString().slice(0, 7), px(p.t) - 40, c.height - 30);
  }
  return c.toDataURL('image/png');
}

/* ---------- generation ---------- */

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

interface GenerateOptions {
  type: ReportType;
  trigger: ReportTrigger;
  generatedBy: string;
  /** Shown in the sign-off block. */
  preparedByLabel: string;
  circuit?: ReportCircuit;
  eventAt?: string;
}

async function generate(opts: GenerateOptions, now: Date = new Date()): Promise<ReportRecord> {
  const [{ renderWeeklyPdf, renderEmergencyPdf }, { loadPdfAssets }] = await Promise.all([import('./reportPdf'), import('./reportAssets')]);
  const pdfAssets = await loadPdfAssets();
  for (let attempt = 0; attempt < 3; attempt++) {
    const docNumber = nextDocNumber(await repo.listReports(), opts.type, now);
    const meta = { type: opts.type, docNumber, issuedAt: now.toISOString(), preparedBy: opts.preparedByLabel };
    let pdf;
    let circuitIds: string[];
    let eventAt: string | null = null;
    let triggerKey: string | null = null;
    if (opts.type === 'weekly') {
      const circuits = await loadReportCircuits(now);
      pdf = renderWeeklyPdf(weeklyReport(circuits, now), meta, weeklyChart(circuits), pdfAssets);
      circuitIds = circuits.map((c) => c.asset.id);
    } else {
      if (!opts.circuit) throw new Error('Emergency report needs a circuit');
      eventAt = opts.eventAt ?? opts.circuit.analysis.current?.date ?? now.toISOString();
      pdf = renderEmergencyPdf(emergencyReport(opts.circuit, eventAt, now), meta, trendChart(opts.circuit), pdfAssets);
      circuitIds = [opts.circuit.asset.id];
      triggerKey = opts.trigger === 'auto' ? emergencyKey(opts.circuit) : null;
    }
    const record: ReportRecord = {
      docNumber, type: opts.type, trigger: opts.trigger, generatedAt: now.toISOString(), generatedBy: opts.generatedBy,
      circuitIds, eventAt, triggerKey, sha256: await sha256Hex(pdf.bytes), pages: pdf.pages,
      pdf: new Blob([pdf.bytes], { type: 'application/pdf' }),
    };
    try {
      await repo.addReport(record); // append-only: a taken number is never overwritten
      return record;
    } catch (e) {
      if (attempt === 2) throw e; // number taken by a parallel generation — try the next one
    }
  }
  throw new Error('Could not allocate a document number');
}

export function generateWeeklyReport(user: { id: string; label: string }): Promise<ReportRecord> {
  return generate({ type: 'weekly', trigger: 'manual', generatedBy: user.id, preparedByLabel: user.label });
}

export function generateEmergencyReport(circuit: ReportCircuit, user: { id: string; label: string }, trigger: ReportTrigger = 'escalation'): Promise<ReportRecord> {
  return generate({ type: 'emergency', trigger, generatedBy: user.id, preparedByLabel: user.label, circuit, eventAt: trigger === 'escalation' ? new Date().toISOString() : undefined });
}

let checking: Promise<ReportRecord[]> | null = null;

/**
 * Fires an emergency report immediately for every circuit in an
 * immediate-action condition (tier modeled on 49 CFR 192.933) that has no
 * report for its current reading yet.
 */
export function checkEmergencies(): Promise<ReportRecord[]> {
  if (checking) return checking;
  checking = (async () => {
    const [circuits, existing] = await Promise.all([loadReportCircuits(), repo.listReports()]);
    const done = new Set(existing.map((r) => r.triggerKey).filter(Boolean));
    const made: ReportRecord[] = [];
    for (const c of circuits) {
      if (!c.analysis.current || !c.analysis.immediate.immediate || done.has(emergencyKey(c))) continue;
      made.push(await generateEmergencyReport(c, { id: 'system', label: 'NEXUS (automatic)' }, 'auto'));
    }
    return made;
  })().finally(() => { checking = null; });
  return checking;
}

/* ---------- delivery ---------- */

export function downloadReport(record: ReportRecord): void {
  const url = URL.createObjectURL(record.pdf);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${record.docNumber}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Phase 1 delivery: a mailto link with recipient, subject and body. A mailto
 * link cannot carry the PDF — the user attaches the downloaded file.
 * Phase 2 adds a server mailer (Resend/SendGrid) that sends the PDF itself;
 * `EMAIL_TRANSPORT` is where that switch will happen.
 */
export const EMAIL_TRANSPORT: 'mailto' | 'server' = 'mailto';

export function mailtoHref(record: ReportRecord, recipient: string): string {
  const urgent = record.type === 'emergency';
  const subject = urgent
    ? `[${record.docNumber}] URGENT — immediate action: ${record.circuitIds.join(', ')}`
    : `[${record.docNumber}] Weekly corrosion status report`;
  const body = [
    urgent ? 'URGENT — IMMEDIATE ACTION / عاجل — إجراء فوري' : 'Weekly corrosion status report / التقرير الأسبوعي لحالة التآكل',
    '',
    `Document: ${record.docNumber}`,
    `Issued: ${record.generatedAt}`,
    `Circuits: ${record.circuitIds.length > 5 ? `${record.circuitIds.length} circuits` : record.circuitIds.join(', ')}`,
    `SHA-256: ${record.sha256}`,
    '',
    `Please find the PDF attached (${record.docNumber}.pdf, downloaded from NEXUS).`,
    '',
    'Demo — synthetic data, not a real KGOC record.',
  ].join('\n');
  return `mailto:${encodeURIComponent(recipient.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
