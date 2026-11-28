/**
 * Client-side PDF rendering for official reports. Loaded on demand (jsPDF is
 * heavy) and fully offline: the font and the logo are embedded in this chunk.
 * Tables are built from data, never from screenshots; charts arrive as PNG.
 */
import { jsPDF } from 'jspdf';
import { autoTable, type CellHookData, type RowInput } from 'jspdf-autotable';
import { STRINGS } from '../i18n/strings';
import type { EmergencyReport, WeeklyReport, AlertRow } from '../lib/reports';
import type { Alert, ReportType } from '../types';

export interface PdfMeta {
  type: ReportType;
  docNumber: string;
  issuedAt: string;
  /** "Name (ID)" or "NEXUS (automatic)". */
  preparedBy: string;
}

/** Embedded assets (base64), so rendering needs no network or file access. */
export interface PdfAssets {
  fontRegularB64: string;
  fontBoldB64: string;
  /** data:image/png;base64,… */
  logoDataUrl: string;
}

export interface RenderedPdf {
  bytes: Uint8Array<ArrayBuffer>;
  pages: number;
}

const PAGE_W = 210;
const M = 14;
const NAVY: [number, number, number] = [11, 18, 32];
const VIOLET: [number, number, number] = [124, 58, 237];
const RED: [number, number, number] = [198, 40, 40];
const AMBER: [number, number, number] = [185, 119, 10];
const MUTED: [number, number, number] = [84, 96, 122];

let LOGO = '';

function setupDoc(assets: PdfAssets): jsPDF {
  LOGO = assets.logoDataUrl;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.addFileToVFS('plex-400.ttf', assets.fontRegularB64);
  doc.addFont('plex-400.ttf', 'Plex', 'normal');
  doc.addFileToVFS('plex-700.ttf', assets.fontBoldB64);
  doc.addFont('plex-700.ttf', 'Plex', 'bold');
  doc.setFont('Plex', 'normal');
  return doc;
}

const kuwaitTime = (iso: string) =>
  `${new Date(new Date(iso).getTime() + 180 * 60_000).toISOString().slice(0, 16).replace('T', ' ')} (Kuwait, UTC+3)`;

const fmt = (n: number | null | undefined, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : n.toFixed(d));
const life = (y: number) => (Number.isFinite(y) ? (y > 50 ? '>50' : y.toFixed(1)) : '>50');

/** English alert wording from the app's own strings (no bidi marks in PDF text). */
function alertEn(a: Pick<Alert, 'reason' | 'params'>): { title: string; detail: string } {
  const en = STRINGS.en;
  let detail: string = en[`alerts.${a.reason}.detail`];
  for (const [k, v] of Object.entries(a.params)) detail = detail.split(`{${k}}`).join(k === 'remainingLife' && v > 50 ? '>50' : String(v));
  // The embedded font has no arrow glyph.
  return { title: en[`alerts.${a.reason}.title`], detail: detail.replace(/\s*→\s*/g, ' — ') };
}

const TITLES: Record<ReportType, { en: string; ar: string }> = {
  weekly: { en: 'Weekly Corrosion Status Report', ar: 'التقرير الأسبوعي لحالة التآكل' },
  emergency: { en: 'Emergency Corrosion Report', ar: 'تقرير تآكل طارئ' },
};

/** Header drawn on every page. Returns the y where content may start. */
function drawHeader(doc: jsPDF, meta: PdfMeta, eventAt: string | null): number {
  doc.addImage(LOGO, 'PNG', M, 9, 15, 13.4);
  doc.setTextColor(...NAVY);
  doc.setFont('Plex', 'bold');
  doc.setFontSize(13);
  doc.text(TITLES[meta.type].en, 33, 15);
  doc.text(TITLES[meta.type].ar, PAGE_W - M, 15, { align: 'right' });
  doc.setFont('Plex', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('Kuwait Gulf Oil Company (KGOC) · Wafra & Khafji pipeline circuits', 33, 20.5);
  doc.text('الشركة الكويتية لنفط الخليج — دوائر خطوط الوفرة والخفجي', PAGE_W - M, 20.5, { align: 'right' });

  doc.setDrawColor(214, 220, 236);
  doc.setFillColor(243, 245, 251);
  doc.roundedRect(M, 24.5, PAGE_W - 2 * M, 8, 1.5, 1.5, 'FD');
  doc.setFontSize(7.5);
  doc.setTextColor(...NAVY);
  doc.setFont('Plex', 'bold');
  doc.text(`Doc No. ${meta.docNumber}`, M + 3, 29.6);
  doc.setFont('Plex', 'normal');
  doc.text(`Issued ${kuwaitTime(meta.issuedAt)}`, 78, 29.6);
  doc.setTextColor(...RED);
  doc.setFont('Plex', 'bold');
  doc.text('Company Confidential · سري', PAGE_W - M - 3, 29.6, { align: 'right' });
  let y = 36;
  if (meta.type === 'emergency') {
    doc.setFillColor(...RED);
    doc.rect(M, y, PAGE_W - 2 * M, 10, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(12);
    doc.text('URGENT — IMMEDIATE ACTION', M + 3, y + 6.8);
    doc.text('عاجل — إجراء فوري', PAGE_W - M - 3, y + 6.8, { align: 'right' });
    y += 14;
    if (eventAt) {
      doc.setTextColor(...NAVY);
      doc.setFont('Plex', 'normal');
      doc.setFontSize(8.5);
      doc.text(`Event recorded ${kuwaitTime(eventAt)}`, M, y);
      y += 5;
    }
  }
  doc.setTextColor(...NAVY);
  doc.setFont('Plex', 'normal');
  return y + 2;
}

function sectionTitle(doc: jsPDF, y: number, en: string, ar: string): number {
  doc.setFont('Plex', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text(en, M, y);
  doc.text(ar, PAGE_W - M, y, { align: 'right' });
  doc.setDrawColor(...VIOLET);
  doc.setLineWidth(0.4);
  doc.line(M, y + 1.6, PAGE_W - M, y + 1.6);
  doc.setFont('Plex', 'normal');
  return y + 5;
}

const lastY = (doc: jsPDF) => (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 60;

function ensureSpace(doc: jsPDF, y: number, needed: number, top: number): number {
  if (y + needed <= 280) return y;
  doc.addPage();
  return top;
}

/*
 * jspdf-autotable draws cell text without jsPDF's bidi step, so Arabic comes
 * out letter-reversed. For cells that contain Arabic, the table leaves the
 * cell blank and we draw each line with doc.text(), which shapes and orders it.
 */
const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s);
const stash = new WeakMap<object, string[]>();

function holdArabic(h: CellHookData): void {
  if (h.cell.text.some(hasArabic)) {
    stash.set(h.cell, h.cell.text);
    h.cell.text = [];
  }
}

function drawArabic(h: CellHookData): void {
  const lines = stash.get(h.cell);
  if (!lines) return;
  const doc = h.doc as jsPDF;
  const st = h.cell.styles;
  doc.setFont('Plex', st.fontStyle === 'bold' ? 'bold' : 'normal');
  doc.setFontSize(st.fontSize);
  const color = st.textColor;
  if (Array.isArray(color)) doc.setTextColor(color[0] ?? 0, color[1] ?? 0, color[2] ?? 0);
  else if (typeof color === 'number') doc.setTextColor(color);
  else doc.setTextColor(String(color));
  const lh = (st.fontSize * doc.getLineHeightFactor()) / doc.internal.scaleFactor;
  const total = lh * lines.length;
  let y = st.valign === 'middle' ? h.cell.y + (h.cell.height - total) / 2 : h.cell.y + h.cell.padding('top');
  for (const line of lines) {
    if (st.halign === 'right') doc.text(line, h.cell.x + h.cell.width - h.cell.padding('right'), y, { baseline: 'top', align: 'right' });
    else if (st.halign === 'center') doc.text(line, h.cell.x + h.cell.width / 2, y, { baseline: 'top', align: 'center' });
    else doc.text(line, h.cell.x + h.cell.padding('left'), y, { baseline: 'top' });
    y += lh;
  }
}

/** Top margin for continuation pages: below the header (and the emergency banner). */
let TABLE_TOP = 40;

const tableBase = () => ({
  willDrawCell: holdArabic,
  didDrawCell: drawArabic,
  styles: { font: 'Plex', fontSize: 7.2, cellPadding: 1.4, textColor: NAVY, lineColor: [214, 220, 236] as [number, number, number], lineWidth: 0.1 },
  headStyles: { font: 'Plex', fontStyle: 'bold' as const, fillColor: NAVY, textColor: [255, 255, 255] as [number, number, number], fontSize: 7, valign: 'middle' as const },
  alternateRowStyles: { fillColor: [247, 248, 252] as [number, number, number] },
  margin: { left: M, right: M, top: TABLE_TOP, bottom: 16 },
});

function signOff(doc: jsPDF, y: number, top: number, meta: PdfMeta): void {
  y = ensureSpace(doc, y, 40, top);
  y = sectionTitle(doc, y + 2, 'Sign-off', 'الاعتماد');
  const w = (PAGE_W - 2 * M - 8) / 3;
  const boxes = [
    { en: 'Prepared by', ar: 'أعدّه', name: meta.preparedBy, date: kuwaitTime(meta.issuedAt).slice(0, 10) },
    { en: 'Reviewed by', ar: 'راجعه', name: '', date: '' },
    { en: 'Approved by', ar: 'اعتمده', name: '', date: '' },
  ];
  boxes.forEach((bx, i) => {
    const x = M + i * (w + 4);
    doc.setDrawColor(214, 220, 236);
    doc.roundedRect(x, y, w, 30, 1.5, 1.5);
    doc.setFont('Plex', 'bold');
    doc.setFontSize(8);
    doc.text(bx.en, x + 2.5, y + 5);
    doc.text(bx.ar, x + w - 2.5, y + 5, { align: 'right' });
    doc.setFont('Plex', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...MUTED);
    doc.text(`Name: ${bx.name}`, x + 2.5, y + 12);
    doc.text('Signature:', x + 2.5, y + 19);
    doc.text(`Date: ${bx.date}`, x + 2.5, y + 26);
    doc.setTextColor(...NAVY);
  });
}

function finish(doc: jsPDF, meta: PdfMeta, eventAt: string | null): RenderedPdf {
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    drawHeader(doc, meta, eventAt);
    doc.setDrawColor(214, 220, 236);
    doc.line(M, 286, PAGE_W - M, 286);
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text('Synthetic demo data — not a real KGOC record · NEXUS', M, 290);
    doc.text(meta.docNumber, PAGE_W / 2, 290, { align: 'center' });
    doc.text(`Page ${p} of ${pages}`, PAGE_W - M, 290, { align: 'right' });
  }
  return { bytes: new Uint8Array(doc.output('arraybuffer')), pages };
}

const sevColor = (s: string): [number, number, number] => (s === 'critical' ? RED : AMBER);

function alertsTable(doc: jsPDF, y: number, rows: AlertRow[]): void {
  const body: RowInput[] = rows.map((a) => {
    const text = alertEn(a);
    return [a.assetId, a.severity === 'critical' ? 'Critical' : 'Warning', text.title, text.detail, a.recommendation];
  });
  autoTable(doc, {
    ...tableBase(),
    startY: y,
    head: [['Circuit\nالدائرة', 'Severity\nالشدة', 'Alert\nالتنبيه', 'Computed values\nالقيم المحسوبة', 'Recommended action\nالإجراء الموصى به']],
    body: body.length ? body : [['—', '—', 'No active alerts', '', '']],
    columnStyles: { 0: { cellWidth: 16, fontStyle: 'bold' }, 1: { cellWidth: 16 }, 2: { cellWidth: 34 }, 3: { cellWidth: 56 }, 4: { cellWidth: 60 } },
    didParseCell: (h) => {
      if (h.section === 'body' && h.column.index === 1 && rows[h.row.index]) {
        h.cell.styles.textColor = sevColor(rows[h.row.index]!.severity);
        h.cell.styles.fontStyle = 'bold';
      }
    },
  });
}

export function renderWeeklyPdf(r: WeeklyReport, meta: PdfMeta, chartPng: string | null, assets: PdfAssets): RenderedPdf {
  const doc = setupDoc(assets);
  const top = drawHeader(doc, meta, null);
  TABLE_TOP = top;
  let y = sectionTitle(doc, top + 2, '1. Summary', '١. الملخص');
  const ctl = r.controlling;
  autoTable(doc, {
    ...tableBase(),
    startY: y,
    theme: 'grid',
    body: [
      ['Active circuits / الدوائر النشطة', String(r.counts.total), 'Average internal rate / متوسط التآكل الداخلي', `${fmt(r.avgInternal, 3)} mm/yr`],
      ['Critical / حرجة', String(r.counts.critical), 'Average external rate / متوسط التآكل الخارجي', `${fmt(r.avgExternal, 3)} mm/yr`],
      ['Warning / تحذير', String(r.counts.warning), 'Active alerts / التنبيهات النشطة', String(r.alerts.length)],
      ['Healthy / سليمة', String(r.counts.healthy), 'Next weekly report / التقرير القادم', 'Thursday / الخميس'],
    ],
    columnStyles: { 0: { cellWidth: 50, fontStyle: 'bold' }, 1: { cellWidth: 20, halign: 'right' }, 2: { cellWidth: 72, fontStyle: 'bold' }, 3: { halign: 'right' } },
  });
  y = lastY(doc) + 6;
  if (ctl) {
    y = sectionTitle(doc, y, '2. Controlling circuit (shortest remaining life)', '٢. الدائرة الحاكمة');
    doc.setFontSize(8.5);
    doc.text(
      `${ctl.asset.id} (${ctl.asset.field}) — ${fmt(ctl.analysis.currentThickness)} mm vs t-min ${fmt(ctl.asset.tMin, 1)} mm · internal ${fmt(ctl.analysis.internal.rate)} / external ${fmt(ctl.analysis.external.rate)} mm/yr · remaining life ${life(ctl.analysis.remainingLife)} yr`,
      M, y + 1, { maxWidth: PAGE_W - 2 * M },
    );
    y += 7;
  }
  if (chartPng) {
    y = ensureSpace(doc, y, 62, top);
    doc.addImage(chartPng, 'PNG', M, y, PAGE_W - 2 * M, 55);
    y += 59;
  }
  y = ensureSpace(doc, y, 30, top);
  y = sectionTitle(doc, y, '3. Active alerts and recommendations', '٣. التنبيهات والتوصيات');
  alertsTable(doc, y, r.alerts);
  y = lastY(doc) + 6;
  y = ensureSpace(doc, y, 30, top);
  y = sectionTitle(doc, y, '4. All circuits', '٤. جميع الدوائر');
  autoTable(doc, {
    ...tableBase(),
    startY: y,
    head: [['Circuit\nالدائرة', 'Field\nالحقل', 'Status\nالحالة', 'Thickness\nmm', 't-min\nmm', 'Internal\nmm/yr', 'External\nmm/yr', 'Band\nالشدة', 'Life\nyr', 'Next inspection\nالفحص القادم']],
    body: r.circuits.map((c) => [
      c.asset.id, c.asset.field, c.status === 'critical' ? 'Critical' : c.status === 'warning' ? 'Warning' : 'Healthy',
      fmt(c.analysis.currentThickness), fmt(c.asset.tMin, 1), fmt(c.analysis.internal.rate), fmt(c.analysis.external.rate),
      c.analysis.internalBand, life(c.analysis.remainingLife), c.analysis.nextInspection ? c.analysis.nextInspection.slice(0, 10) : '—',
    ]),
    columnStyles: { 0: { fontStyle: 'bold' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 8: { halign: 'right' } },
    didParseCell: (h) => {
      if (h.section === 'body' && h.column.index === 2) {
        const v = String(h.cell.raw);
        if (v !== 'Healthy') { h.cell.styles.textColor = v === 'Critical' ? RED : AMBER; h.cell.styles.fontStyle = 'bold'; }
      }
    },
  });
  signOff(doc, lastY(doc) + 6, top, meta);
  return finish(doc, meta, null);
}

export function renderEmergencyPdf(r: EmergencyReport, meta: PdfMeta, chartPng: string | null, assets: PdfAssets): RenderedPdf {
  const doc = setupDoc(assets);
  const top = drawHeader(doc, meta, r.eventAt);
  TABLE_TOP = top;
  const c = r.circuit;
  const a = c.analysis;
  let y = sectionTitle(doc, top + 2, `1. Circuit ${c.asset.id}`, '١. الدائرة');
  autoTable(doc, {
    ...tableBase(),
    startY: y,
    theme: 'grid',
    body: [
      ['Field / الحقل', `${c.asset.field}`, 'Position / الموقع', `${c.asset.lat.toFixed(5)}, ${c.asset.lng.toFixed(5)}`],
      ['Material / المادة', c.asset.material, 'Diameter / القطر', `${c.asset.diameter} mm`],
      ['Operating pressure / ضغط التشغيل', `${c.asset.pressure} bar`, 'Service / الخدمة', c.asset.service],
    ],
    columnStyles: { 0: { cellWidth: 50, fontStyle: 'bold' }, 2: { cellWidth: 40, fontStyle: 'bold' } },
  });
  y = sectionTitle(doc, lastY(doc) + 7, '2. Condition (computed by the NEXUS engine)', '٢. الحالة');
  const triggers = a.immediate.triggers.map((t) => (t === 'below_tmin' ? 'below t-min' : t === 'wall_loss' ? 'wall loss > 80 %' : 'failure pressure ≤ 1.1 × operating'));
  autoTable(doc, {
    ...tableBase(),
    startY: y,
    theme: 'grid',
    body: [
      ['Current thickness / السماكة الحالية', `${fmt(a.currentThickness)} mm`, 't-min / الحد الأدنى', `${fmt(c.asset.tMin, 1)} mm`],
      ['Wall loss / فقد الجدار', `${fmt(a.immediate.wallLossFraction * 100, 0)} %`, 'Remaining life / العمر المتبقي', `${life(a.remainingLife)} yr`],
      ['Failure pressure / ضغط الانهيار', `${fmt(a.immediate.failurePressureBar, 0)} bar`, 'Ratio to operating / النسبة', `${fmt(a.immediate.pressureRatio)} ×`],
      ['Internal rate / التآكل الداخلي', `${fmt(a.internal.rate)} mm/yr (${a.internalBand})`, 'External rate / التآكل الخارجي', `${fmt(a.external.rate)} mm/yr (${a.externalBand})`],
      ['Immediate-tier triggers / مسببات الحالة الفورية', triggers.length ? triggers.join(', ') : 'none (escalated by a manager)', 'Tier basis / الأساس', 'Modeled on 49 CFR 192.933; configurable'],
    ],
    columnStyles: { 0: { cellWidth: 50, fontStyle: 'bold' }, 2: { cellWidth: 40, fontStyle: 'bold' } },
  });
  y = lastY(doc) + 6;
  if (chartPng) {
    y = ensureSpace(doc, y, 62, top);
    doc.addImage(chartPng, 'PNG', M, y, PAGE_W - 2 * M, 55);
    y += 59;
  }
  y = ensureSpace(doc, y, 30, top);
  y = sectionTitle(doc, y, '3. Alerts and required actions', '٣. التنبيهات والإجراءات المطلوبة');
  alertsTable(doc, y, r.alerts);
  signOff(doc, lastY(doc) + 6, top, meta);
  return finish(doc, meta, r.eventAt);
}
