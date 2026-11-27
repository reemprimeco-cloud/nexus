/**
 * NEXUS corrosion engine — pure functions only (no I/O, no Date.now()).
 *
 * Conventions
 *  - Thickness in mm, rates in mm/yr, time in years, pressure in bar.
 *  - API 570: both a short-term and a long-term rate are computed and the
 *    worst (highest) one governs remaining life and the inspection interval.
 *  - UT measures total wall loss. The measured rate is attributed to the
 *    internal and external surfaces with a screening-level severity model
 *    driven by process data (water cut, H2S, CO2, temperature) and by
 *    coating / cathodic-protection / soil condition. See DATA_USED.md.
 */
import type { Asset, CoatingGrade, Reading, Service, SoilType } from '../types';

export const DAYS_PER_YEAR = 365.25;
const MS_PER_YEAR = DAYS_PER_YEAR * 24 * 3600 * 1000;

/** A short-term baseline must be at least this old, otherwise UT noise dominates. */
export const MIN_SHORT_TERM_INTERVAL_YEARS = 0.25;
/** Cap on the thickness-inspection interval (API 570, class 2 piping). */
export const MAX_INSPECTION_INTERVAL_YEARS = 10;
export const DEFAULT_TARGET_PPM = 25;
/** 1 ppm (v/v) = 1 mL per m³ = 0.001 L per m³. */
export const PPM_TO_LITRES_PER_M3 = 0.001;
export const DESIGN_FACTOR = 0.72;
/** CP protection criterion: −850 mV vs Cu/CuSO4 or more negative. */
export const CP_PROTECTED_MV = -850;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function yearsBetween(from: string | Date, to: string | Date): number {
  return (new Date(to).getTime() - new Date(from).getTime()) / MS_PER_YEAR;
}

/** Wall-loss rate between two thickness values. Apparent metal growth is treated as 0. */
export function corrosionRate(thicknessBefore: number, thicknessAfter: number, years: number): number {
  if (!(years > 0)) return 0;
  return Math.max(0, (thicknessBefore - thicknessAfter) / years);
}

/** Short-term rate: (previous − current) / years between the two readings. */
export const shortTermRate = corrosionRate;

/** Long-term rate: (original − current) / age in service. */
export const longTermRate = corrosionRate;

/** Remaining life = (current − t-min) / rate. 0 at or below t-min, Infinity when not corroding. */
export function remainingLife(currentThickness: number, tMin: number, rate: number): number {
  const margin = currentThickness - tMin;
  if (margin <= 0) return 0;
  if (!(rate > 0)) return Infinity;
  return margin / rate;
}

/** Inspection interval = half the remaining life, capped. */
export function inspectionIntervalYears(remainingLifeYears: number): number {
  return Math.min(Math.max(0, remainingLifeYears) / 2, MAX_INSPECTION_INTERVAL_YEARS);
}

export function nextInspectionDate(lastInspection: string | Date, remainingLifeYears: number): Date {
  const base = new Date(lastInspection).getTime();
  return new Date(base + inspectionIntervalYears(remainingLifeYears) * MS_PER_YEAR);
}

/**
 * Minimum required wall thickness from design pressure (Barlow, ASME B31.4 form):
 * t = P·D / (2·S·F·E), with an optional structural floor.
 */
export function minimumThickness(input: {
  pressureBar: number;
  diameterMm: number;
  smysMpa: number;
  designFactor?: number;
  jointFactor?: number;
  structuralMinMm?: number;
}): number {
  const { pressureBar, diameterMm, smysMpa, designFactor = DESIGN_FACTOR, jointFactor = 1, structuralMinMm = 0 } = input;
  const pressureMpa = pressureBar / 10;
  const t = (pressureMpa * diameterMm) / (2 * smysMpa * designFactor * jointFactor);
  return Math.max(t, structuralMinMm);
}

/* ---------- internal / external attribution ---------- */

export interface InternalDrivers {
  service: Service;
  waterCut: number;
  h2s: number;
  co2: number;
  temp: number;
}

export interface ExternalDrivers {
  coatingGrade: CoatingGrade;
  cpReading: number;
  soil: SoilType;
}

const COATING_FACTOR: Record<CoatingGrade, number> = { A: 0.3, B: 0.7, C: 1.5, D: 2.5 };
const SOIL_FACTOR: Record<SoilType, number> = { gravel: 0.6, sand: 0.8, marine: 1.4, sabkha: 1.6 };

/** Dimensionless internal corrosivity index (higher = more aggressive fluid). */
export function internalSeverityIndex(d: InternalDrivers): number {
  const water = 0.4 + 1.6 * clamp(d.waterCut / 100, 0, 1);
  const co2 = 1 + 0.25 * clamp(d.co2, 0, 10);
  const h2s = d.service === 'sour' ? 1.3 + Math.min(0.7, Math.max(0, d.h2s) / 20000) : 1;
  const temp = 1 + clamp((d.temp - 30) / 100, 0, 0.6);
  return water * co2 * h2s * temp;
}

/** Dimensionless external corrosivity index from coating, CP and soil. */
export function externalSeverityIndex(d: ExternalDrivers): number {
  const cp = d.cpReading <= CP_PROTECTED_MV ? 0.4 : d.cpReading <= -750 ? 0.9 : 1.6;
  return COATING_FACTOR[d.coatingGrade] * cp * SOIL_FACTOR[d.soil];
}

/** Fraction (0–1) of measured wall loss attributed to the internal surface. */
export function internalShare(internal: InternalDrivers, external: ExternalDrivers): number {
  const i = internalSeverityIndex(internal);
  const e = externalSeverityIndex(external);
  return i + e > 0 ? i / (i + e) : 0.5;
}

/* ---------- inhibitor dosing ---------- */

/** dose (L/day) = flow (m³/day) × target (ppm) × 0.001. */
export function requiredDose(flowRateM3d: number, targetPpm: number): number {
  if (!(flowRateM3d > 0) || !(targetPpm > 0)) return 0;
  return flowRateM3d * targetPpm * PPM_TO_LITRES_PER_M3;
}

/** Concentration actually achieved (ppm) by an injection rate at a given flow. */
export function achievedPpm(injectedLpd: number, flowRateM3d: number): number {
  if (!(flowRateM3d > 0)) return 0;
  return Math.max(0, injectedLpd) / (flowRateM3d * PPM_TO_LITRES_PER_M3);
}

export interface DosingResult {
  requiredLpd: number;
  injectedLpd: number;
  /** L/day still to add to reach the target. */
  deficitLpd: number;
  achievedPpm: number;
  /** injected / required, 0–∞ (1 = on target). */
  coverage: number;
}

export function dosingStatus(flowRateM3d: number, targetPpm: number, injectedLpd: number): DosingResult {
  const required = requiredDose(flowRateM3d, targetPpm);
  const injected = Math.max(0, injectedLpd);
  return {
    requiredLpd: required,
    injectedLpd: injected,
    deficitLpd: Math.max(0, required - injected),
    achievedPpm: achievedPpm(injected, flowRateM3d),
    coverage: required > 0 ? injected / required : 1,
  };
}

/* ---------- full circuit assessment ---------- */

export interface SurfaceRates {
  shortTerm: number | null;
  longTerm: number;
  /** Worst of short/long term for this surface. */
  rate: number;
}

export interface CircuitAnalysis {
  assetId: string;
  tMin: number;
  /** Latest reading, or null when the circuit has never been inspected. */
  current: Reading | null;
  /** Reading used as the short-term baseline. */
  baseline: Reading | null;
  currentThickness: number;
  ageYears: number;
  shortTermRate: number | null;
  longTermRate: number;
  /** Worst of short-term / long-term (API 570). */
  governingRate: number;
  governingBasis: 'short' | 'long';
  internalShare: number;
  internal: SurfaceRates;
  external: SurfaceRates;
  /** current − t-min (mm). */
  margin: number;
  remainingLife: number;
  inspectionIntervalYears: number;
  /** ISO date, null when there is no reading to count from. */
  nextInspection: string | null;
}

export function sortReadings(readings: readonly Reading[]): Reading[] {
  return [...readings].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export function analyzeCircuit(asset: Asset, readings: readonly Reading[]): CircuitAnalysis {
  const sorted = sortReadings(readings);
  const current = sorted.length > 0 ? sorted[sorted.length - 1]! : null;
  const currentThickness = current ? current.thickness : asset.originalThickness;
  const asOf = current ? current.date : asset.installDate;
  const ageYears = Math.max(0, yearsBetween(asset.installDate, asOf));

  // Short-term baseline: the most recent earlier reading that is old enough.
  let baseline: Reading | null = null;
  if (current) {
    for (let i = sorted.length - 2; i >= 0; i--) {
      const candidate = sorted[i]!;
      if (yearsBetween(candidate.date, current.date) >= MIN_SHORT_TERM_INTERVAL_YEARS) {
        baseline = candidate;
        break;
      }
    }
  }

  const st = baseline && current
    ? shortTermRate(baseline.thickness, current.thickness, yearsBetween(baseline.date, current.date))
    : null;
  const lt = longTermRate(asset.originalThickness, currentThickness, ageYears);
  const governingRate = Math.max(st ?? 0, lt);
  const governingBasis: 'short' | 'long' = st !== null && st >= lt ? 'short' : 'long';

  const share = internalShare(asset, {
    coatingGrade: current?.coatingGrade ?? 'B',
    cpReading: current?.cpReading ?? CP_PROTECTED_MV,
    soil: asset.soil,
  });
  const split = (fraction: number): SurfaceRates => ({
    shortTerm: st === null ? null : st * fraction,
    longTerm: lt * fraction,
    rate: governingRate * fraction,
  });

  const life = remainingLife(currentThickness, asset.tMin, governingRate);
  return {
    assetId: asset.id,
    tMin: asset.tMin,
    current,
    baseline,
    currentThickness,
    ageYears,
    shortTermRate: st,
    longTermRate: lt,
    governingRate,
    governingBasis,
    internalShare: share,
    internal: split(share),
    external: split(1 - share),
    margin: currentThickness - asset.tMin,
    remainingLife: life,
    inspectionIntervalYears: inspectionIntervalYears(life),
    nextInspection: current ? nextInspectionDate(current.date, life).toISOString() : null,
  };
}
