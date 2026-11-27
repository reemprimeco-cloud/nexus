/**
 * Synthetic seed — 148 pipe circuits across Wafra (onshore) and Khafji (offshore).
 *
 * ALL DATA IS FABRICATED for the hackathon demo. Nothing here is real KGOC
 * data. Every assumption is documented in DATA_USED.md.
 *
 * The generator is deterministic (fixed PRNG seed) so every device shows the
 * same dataset. Thickness history is built backwards from a target current
 * state, so each profile lands in a known alert state.
 */
import {
  DAYS_PER_YEAR,
  DEFAULT_TARGET_PPM,
  internalShare,
  minimumThickness,
  requiredDose,
  yearsBetween,
} from '../lib/corrosion';
import type { Asset, CoatingGrade, Dosing, FieldName, Reading, Service, SoilType } from '../types';

export interface SeedData {
  assets: Asset[];
  readings: Reading[];
  dosing: Dosing[];
}

export const SEED_VERSION = 2;
export const WAFRA_BASE = { lat: 28.5894, lng: 47.8886 };
/** Fabricated offshore centre point for the Khafji cluster. */
export const KHAFJI_BASE = { lat: 28.47, lng: 48.78 };
export const STRUCTURAL_MIN_MM = 3;
const READING_YEARS = [2022, 2023, 2024, 2025, 2026] as const;

type Profile =
  | 'healthy'
  | 'pristine'
  | 'nearWarnMargin'
  | 'nearWarnLife'
  | 'spike'
  | 'spikeSevere'
  | 'overdue'
  | 'underdosed'
  | 'inhibitorStopped';

const SPECIAL: Record<string, Profile> = {
  'KF-317': 'inhibitorStopped',
  'WF-131': 'spike',
  'WF-176': 'spike',
  'KF-309': 'spikeSevere',
  'WF-143': 'overdue',
  'KF-322': 'overdue',
  'WF-109': 'nearWarnMargin',
  'WF-152': 'nearWarnLife',
  'WF-167': 'nearWarnMargin',
  'WF-188': 'nearWarnLife',
  'KF-304': 'nearWarnMargin',
  'KF-327': 'nearWarnLife',
  'KF-333': 'nearWarnMargin',
  'WF-112': 'underdosed',
  'WF-139': 'underdosed',
  'WF-161': 'underdosed',
  'WF-195': 'underdosed',
  'KF-312': 'underdosed',
  'KF-330': 'underdosed',
};

const MATERIALS = [
  { name: 'API 5L Gr.B', smys: 241 },
  { name: 'API 5L X42', smys: 290 },
  { name: 'API 5L X52', smys: 359 },
  { name: 'API 5L X60', smys: 414 },
] as const;
const DIAMETERS = [168.3, 219.1, 273.1, 323.9, 406.4, 508] as const;

/* ---------- deterministic helpers ---------- */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (n: number, d: number) => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 6, 0, 0)).toISOString();

/* ---------- generator ---------- */

export function generateSeed(): SeedData {
  const rnd = mulberry32(20260148);
  const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
  const int = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(rnd() * items.length)]!;

  const assets: Asset[] = [];
  const readings: Reading[] = [];
  const dosing: Dosing[] = [];

  const ids: Array<{ id: string; field: FieldName }> = [];
  for (let n = 101; n <= 210; n++) ids.push({ id: `WF-${n}`, field: 'Wafra' }); // 110 onshore
  for (let n = 301; n <= 338; n++) ids.push({ id: `KF-${n}`, field: 'Khafji' }); // 38 offshore

  for (const { id, field } of ids) {
    if (id === 'WF-204' || id === 'WF-118') {
      // Keep the PRNG stream aligned regardless of the hand-built cases.
      rnd();
      const built = id === 'WF-204' ? buildWF204() : buildWF118();
      assets.push(built.asset);
      readings.push(...built.readings);
      dosing.push(built.dosing);
      continue;
    }

    const profile: Profile = SPECIAL[id] ?? (rnd() < 0.22 ? 'pristine' : 'healthy');
    const controlled = profile !== 'healthy' && profile !== 'pristine' && profile !== 'underdosed';

    /* --- design --- */
    const material = pick(MATERIALS);
    const diameter = pick(DIAMETERS);
    const pressure = round(between(28, 96), 1);
    const tMin = round(
      minimumThickness({ pressureBar: pressure, diameterMm: diameter, smysMpa: material.smys, structuralMinMm: STRUCTURAL_MIN_MM }),
      1,
    );
    const installYear = int(2005, 2018);
    const installDate = iso(installYear, int(1, 12), 1);

    /* --- process (internal drivers) --- */
    const service: Service = rnd() < (field === 'Wafra' ? 0.7 : 0.5) ? 'sour' : 'sweet';
    const waterCut = round(between(15, 85), 0);
    const h2s = service === 'sour' ? round(between(800, 18000), -1) : round(between(5, 45), 0);
    const co2 = round(between(0.5, 5.5), 1);
    const temp = round(between(38, 82), 0);

    /* --- environment (external drivers) --- */
    const soilRoll = rnd();
    const soil: SoilType = field === 'Khafji' ? 'marine' : soilRoll < 0.5 ? 'sand' : soilRoll < 0.8 ? 'sabkha' : 'gravel';
    const poorExternal = rnd() < 0.15;
    const coatingStart: CoatingGrade = poorExternal ? 'C' : rnd() < 0.45 ? 'A' : 'B';
    const cpBase = poorExternal ? between(-840, -720) : between(-1080, -880);

    /* --- inspection dates --- */
    const month = int(1, 10);
    const day = int(3, 25);
    const dates =
      profile === 'overdue'
        ? // Last inspected January 2025 and never revisited → interval has lapsed.
          [iso(2022, 1, day), iso(2022, 10, day), iso(2023, 7, day), iso(2024, 4, day), iso(2025, 1, day)]
        : READING_YEARS.map((y) => iso(y, month, Math.min(28, day + int(-2, 3))));

    /* --- corrosion behaviour by profile --- */
    let rate: number; // typical interval rate (mm/yr)
    let lastRate: number; // rate over the most recent interval
    let margin: number; // current thickness − t-min
    switch (profile) {
      case 'pristine':
        rate = between(0.02, 0.045);
        lastRate = rate;
        margin = Math.max(0.25 * tMin + 0.3, rate * between(18, 40));
        break;
      case 'nearWarnMargin':
        margin = between(0.13, 0.18) * tMin;
        rate = margin / between(6.5, 9);
        lastRate = rate;
        break;
      case 'nearWarnLife':
        rate = between(0.19, 0.3);
        lastRate = rate;
        margin = Math.max(rate * between(3.3, 4.5), 0.24 * tMin);
        rate = lastRate = margin / between(3.3, 4.5);
        break;
      case 'spike':
        rate = between(0.06, 0.09);
        lastRate = rate * between(3.4, 4.2);
        margin = Math.max(lastRate * between(7.5, 10), 0.25 * tMin + 0.3);
        break;
      case 'spikeSevere':
        rate = 0.14;
        lastRate = 0.56;
        margin = Math.max(lastRate * 6.5, 0.25 * tMin + 0.3);
        break;
      case 'overdue':
        margin = Math.max(0.66, 0.13 * tMin);
        rate = lastRate = margin / 3.2;
        break;
      case 'inhibitorStopped':
        rate = 0.15;
        lastRate = 0.27;
        margin = Math.max(lastRate * 8, 0.25 * tMin + 0.3);
        break;
      default:
        rate = between(0.03, 0.12);
        lastRate = rate;
        margin = Math.max(0.24 * tMin + 0.25, rate * between(9, 20));
    }

    /* --- thickness history, built backwards from the current state --- */
    const noise = () => (controlled ? between(0.97, 1.03) : between(0.86, 1.14));
    const thickness: number[] = new Array<number>(dates.length);
    thickness[dates.length - 1] = round(tMin + margin, 2);
    for (let i = dates.length - 2; i >= 0; i--) {
      const years = yearsBetween(dates[i]!, dates[i + 1]!);
      const r = i === dates.length - 2 ? lastRate * (controlled ? 1 : noise()) : rate * noise();
      thickness[i] = round(thickness[i + 1]! + r * years, 2);
    }
    const preHistoryYears = Math.max(1, yearsBetween(installDate, dates[0]!));
    const originalThickness = Math.max(
      round(thickness[0]! + rate * between(0.8, 1.0) * preHistoryYears, 1),
      round(thickness[0]! + 0.1, 1),
    );

    /* --- records --- */
    const base = field === 'Wafra' ? WAFRA_BASE : KHAFJI_BASE;
    const lat = round(base.lat + (rnd() - 0.5) * 0.12, 5);
    const lng = round(base.lng + (rnd() - 0.5) * 0.15, 5);

    assets.push({
      id, field, material: material.name, smysMpa: material.smys, diameter, originalThickness, tMin,
      service, waterCut, h2s, co2, pressure, temp, soil, installDate, lat, lng,
    });

    const degradeAt = rnd() < 0.2 ? int(2, 4) : 99; // some coatings drop a grade over the history
    dates.forEach((date, i) => {
      readings.push({
        id: `${id}-${i + 1}`,
        assetId: id,
        date,
        thickness: thickness[i]!,
        coatingGrade: i >= degradeAt ? nextGrade(coatingStart) : coatingStart,
        cpReading: Math.round(cpBase + between(-18, 18)),
        syncState: 'synced',
        lat, lng,
        accuracy: null,
        source: 'seed',
      });
    });

    const flowRate = round(between(300, 4200), -1);
    const required = requiredDose(flowRate, DEFAULT_TARGET_PPM);
    const injectedLpd =
      profile === 'inhibitorStopped' ? 0
      : profile === 'underdosed' ? round(required * between(0.5, 0.74), 1)
      : round(required * between(0.96, 1.08), 1);
    dosing.push({ assetId: id, flowRate, targetPpm: DEFAULT_TARGET_PPM, injectedLpd });
  }

  readings.push(...demoFieldReadings(assets, readings));
  return { assets, readings, dosing };
}

/**
 * Dummy "entered on this device" readings so the technician's list is not
 * empty in the demo: three healthy circuits and three in the warning band,
 * each continuing its own trend into November 2026. Two are left pending sync.
 */
const DEMO_FIELD: ReadonlyArray<{ id: string; day: number; hour: number; pending?: boolean }> = [
  { id: 'WF-109', day: 24, hour: 9, pending: true }, // warning — approaching t-min
  { id: 'WF-101', day: 24, hour: 7, pending: true }, // healthy
  { id: 'KF-304', day: 23, hour: 11 }, // warning — approaching t-min
  { id: 'KF-301', day: 23, hour: 8 }, // healthy
  { id: 'WF-195', day: 22, hour: 10 }, // warning — inhibitor under-dosed
  { id: 'WF-102', day: 22, hour: 6 }, // healthy
];

function demoFieldReadings(assets: Asset[], seeded: Reading[]): Reading[] {
  const out: Reading[] = [];
  for (const d of DEMO_FIELD) {
    const asset = assets.find((a) => a.id === d.id);
    const history = seeded.filter((r) => r.assetId === d.id);
    const last = history[history.length - 1];
    const prev = history[history.length - 2];
    if (!asset || !last || !prev) continue;
    const date = new Date(Date.UTC(2026, 10, d.day, d.hour, 12 + d.day, 0)).toISOString();
    const rate = Math.max(0, (prev.thickness - last.thickness) / yearsBetween(prev.date, last.date));
    out.push({
      id: `${d.id}-field-1`,
      assetId: d.id,
      date,
      thickness: round(last.thickness - rate * yearsBetween(last.date, date), 2),
      coatingGrade: last.coatingGrade,
      cpReading: last.cpReading - 2,
      syncState: d.pending ? 'pending' : 'synced',
      lat: round(asset.lat + 0.00012, 5),
      lng: round(asset.lng - 0.00009, 5),
      accuracy: 6 + (d.day % 5),
      source: 'field',
    });
  }
  return out;
}

function nextGrade(g: CoatingGrade): CoatingGrade {
  return g === 'A' ? 'B' : g === 'B' ? 'C' : 'D';
}

interface BuiltCircuit {
  asset: Asset;
  readings: Reading[];
  dosing: Dosing;
}

function seedReadings(asset: Asset, rows: Array<[date: string, thickness: number]>, coating: CoatingGrade, cp: number): Reading[] {
  return rows.map(([date, thickness], i) => ({
    id: `${asset.id}-${i + 1}`,
    assetId: asset.id,
    date,
    thickness,
    coatingGrade: coating,
    cpReading: cp - i * 3,
    syncState: 'synced' as const,
    lat: asset.lat,
    lng: asset.lng,
    accuracy: null,
    source: 'seed' as const,
  }));
}

/**
 * WF-204 — near-failure showcase: inhibitor injection stopped, internal rate
 * 0.61 mm/yr, remaining life 2.1 yr. The last two thickness values are
 * back-solved through the engine's own attribution model so the numbers hold
 * to the displayed precision.
 */
function buildWF204(): BuiltCircuit {
  const smysMpa = 359;
  const diameter = 323.9;
  const pressure = 68;
  const tMin = round(minimumThickness({ pressureBar: pressure, diameterMm: diameter, smysMpa, structuralMinMm: STRUCTURAL_MIN_MM }), 1);
  const asset: Asset = {
    id: 'WF-204', field: 'Wafra', material: 'API 5L X52', smysMpa, diameter,
    originalThickness: 0, tMin, service: 'sour', waterCut: 72, h2s: 9500, co2: 3.8,
    pressure, temp: 71, soil: 'sand', installDate: iso(2012, 3, 1),
    lat: 28.60412, lng: 47.90218,
  };
  const coating: CoatingGrade = 'B';
  const cp = -930;
  const share = internalShare(asset, { coatingGrade: coating, cpReading: cp - 12, soil: asset.soil });

  const dates = [iso(2022, 9, 12), iso(2023, 9, 14), iso(2024, 9, 13), iso(2025, 9, 14), iso(2026, 9, 14)];
  const years = yearsBetween(dates[3]!, dates[4]!);
  const targetTotal = 0.61 / share;

  // Search the 0.01 mm grid around the analytic solution for the best match.
  let best = { curr: 0, prev: 0, err: Infinity };
  for (let dc = -4; dc <= 4; dc++) {
    const curr = round(tMin + 2.1 * targetTotal + dc / 100, 2);
    for (let dp = -4; dp <= 4; dp++) {
      const prev = round(curr + targetTotal * years + dp / 100, 2);
      const total = (prev - curr) / years;
      const err = Math.abs(total * share - 0.61) * 10 + Math.abs((curr - tMin) / total - 2.1);
      if (err < best.err) best = { curr, prev, err };
    }
  }

  const t3 = round(best.prev + 0.25, 2);
  const t2 = round(t3 + 0.24, 2);
  const t1 = round(t2 + 0.24, 2);
  asset.originalThickness = round(t1 + 0.24 * yearsBetween(asset.installDate, dates[0]!), 1);

  const rows: Array<[string, number]> = [
    [dates[0]!, t1], [dates[1]!, t2], [dates[2]!, t3], [dates[3]!, best.prev], [dates[4]!, best.curr],
  ];
  return {
    asset,
    readings: seedReadings(asset, rows, coating, cp),
    dosing: { assetId: asset.id, flowRate: 2400, targetPpm: DEFAULT_TARGET_PPM, injectedLpd: 0 },
  };
}

/** WF-118 — wall at 6.80 mm against a 6.2 mm t-min (margin under 10 %). */
function buildWF118(): BuiltCircuit {
  const smysMpa = 359;
  const diameter = 406.4;
  const pressure = 78.9;
  const tMin = round(minimumThickness({ pressureBar: pressure, diameterMm: diameter, smysMpa, structuralMinMm: STRUCTURAL_MIN_MM }), 1);
  const asset: Asset = {
    id: 'WF-118', field: 'Wafra', material: 'API 5L X52', smysMpa, diameter,
    originalThickness: 9.5, tMin, service: 'sour', waterCut: 64, h2s: 6200, co2: 2.9,
    pressure, temp: 66, soil: 'sabkha', installDate: iso(2011, 5, 1),
    lat: 28.57136, lng: 47.86054,
  };
  const rows: Array<[string, number]> = [
    [iso(2022, 6, 8), 7.56], [iso(2023, 6, 7), 7.37], [iso(2024, 6, 9), 7.18], [iso(2025, 6, 8), 6.99], [iso(2026, 6, 9), 6.8],
  ];
  const flowRate = 1800;
  return {
    asset,
    readings: seedReadings(asset, rows, 'C', -842),
    dosing: { assetId: asset.id, flowRate, targetPpm: DEFAULT_TARGET_PPM, injectedLpd: round(requiredDose(flowRate, DEFAULT_TARGET_PPM) * 0.98, 1) },
  };
}

export const SEED_NOTE = `Synthetic dataset v${SEED_VERSION} — ${DAYS_PER_YEAR} d/yr basis`;
