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
import type { Asset, CoatingGrade, Dosing, FlowUnit, PpmBasis, Reading, Service, SoilType } from '../types';

export const DAYS_PER_YEAR = 365.25;
const MS_PER_YEAR = DAYS_PER_YEAR * 24 * 3600 * 1000;

/** A short-term baseline must be at least this old, otherwise UT noise dominates. */
export const MIN_SHORT_TERM_INTERVAL_YEARS = 0.25;
/** Cap on the thickness-inspection interval (API 570, class 2 piping). */
export const MAX_INSPECTION_INTERVAL_YEARS = 10;
export const DEFAULT_TARGET_PPM = 25;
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

/** US oil barrel in litres. */
export const BBL_TO_LITRES = 158.987;
/**
 * Default active-ingredient fraction of the inhibitor product (40 %).
 * Assumption for the demo — set per product from its data sheet.
 */
export const DEFAULT_ACTIVE_FRACTION = 0.4;

export function flowToLitresPerDay(value: number, unit: FlowUnit): number {
  if (!(value > 0)) return 0;
  return unit === 'm3d' ? value * 1000 : unit === 'bbld' ? value * BBL_TO_LITRES : value;
}

export interface DoseInput {
  flowRate: number;
  flowUnit: FlowUnit;
  targetPpm: number;
  ppmBasis: PpmBasis;
  activeFraction: number;
  /** Water cut (%), used when the ppm basis is the water phase. */
  waterCut: number;
}

/** Litres per day the target concentration applies to (total fluid, or water phase only). */
export function treatedLitresPerDay(d: Pick<DoseInput, 'flowRate' | 'flowUnit' | 'ppmBasis' | 'waterCut'>): number {
  const q = flowToLitresPerDay(d.flowRate, d.flowUnit);
  return d.ppmBasis === 'water' ? q * Math.min(100, Math.max(0, d.waterCut)) / 100 : q;
}

/** L/day of product = Q (L/day) × ppm / 1,000,000 / active fraction. */
export function requiredDose(d: DoseInput): number {
  const q = treatedLitresPerDay(d);
  if (!(q > 0) || !(d.targetPpm > 0) || !(d.activeFraction > 0) || d.activeFraction > 1) return 0;
  return (q * d.targetPpm) / 1_000_000 / d.activeFraction;
}

/** Active-ingredient concentration (ppm) actually achieved by an injection rate. */
export function achievedPpm(injectedLpd: number, d: DoseInput): number {
  const q = treatedLitresPerDay(d);
  if (!(q > 0) || !(d.activeFraction > 0)) return 0;
  return (Math.max(0, injectedLpd) * d.activeFraction * 1_000_000) / q;
}

export interface DosingResult {
  requiredLpd: number;
  injectedLpd: number;
  /** L/day still to add to reach the target. */
  deficitLpd: number;
  achievedPpm: number;
  /** injected / required, 0–∞ (1 = on target). */
  coverage: number;
  /** Inhibitor availability A (0–1): coverage capped at 1. */
  availability: number;
}

export function dosingStatus(d: DoseInput, injectedLpd: number): DosingResult {
  const required = requiredDose(d);
  const injected = Math.max(0, injectedLpd);
  const coverage = required > 0 ? injected / required : 1;
  return {
    requiredLpd: required,
    injectedLpd: injected,
    deficitLpd: Math.max(0, required - injected),
    achievedPpm: achievedPpm(injected, d),
    coverage,
    availability: Math.min(1, Math.max(0, coverage)),
  };
}

/** Dosing record + the circuit's water cut → calculator input. */
export const doseInput = (dosing: Dosing, waterCut: number): DoseInput => ({ ...dosing, waterCut });

/* ---------- inhibitor availability model ---------- */

/**
 * Design inhibitor efficiency (fraction of corrosion removed when dosing is on
 * target). 90 % is a common design value; configurable.
 */
export const INHIBITOR_EFFICIENCY = 0.9;
/**
 * Screening scale for the uninhibited rate: mm/yr per unit of the internal
 * severity index. Uncalibrated demo assumption (see DATA_USED.md).
 */
export const UCR_PER_SEVERITY = 0.25;

/** UCR — uninhibited internal corrosion rate for the fluid (mm/yr). */
export function uninhibitedRate(d: InternalDrivers): number {
  return UCR_PER_SEVERITY * internalSeverityIndex(d);
}

/** ICR — internal rate with inhibitor at target (mm/yr). */
export function inhibitedRate(ucr: number, efficiency = INHIBITOR_EFFICIENCY): number {
  return ucr * (1 - Math.min(1, Math.max(0, efficiency)));
}

/** CR_eff = ICR·A + UCR·(1−A). A = inhibitor availability (0–1). */
export function effectiveRate(icr: number, ucr: number, availability: number): number {
  const a = Math.min(1, Math.max(0, availability));
  return icr * a + ucr * (1 - a);
}

/* ---------- severity bands ---------- */

export type RateBand = 'low' | 'moderate' | 'high' | 'severe';
/** Upper bounds (mm/yr): ≤0.1 low · ≤0.5 moderate · ≤1.0 high · above severe. Industry-typical; configurable. */
export const RATE_BANDS = { low: 0.1, moderate: 0.5, high: 1.0 } as const;

export function rateBand(rate: number, bands: { low: number; moderate: number; high: number } = RATE_BANDS): RateBand {
  if (!(rate > bands.low)) return 'low';
  if (rate <= bands.moderate) return 'moderate';
  if (rate <= bands.high) return 'high';
  return 'severe';
}

/* ---------- immediate-action tier (modeled on 49 CFR 192.933) ---------- */

/**
 * Conditions that call for immediate action. Modeled on 49 CFR 192.933
 * "immediate repair conditions"; the numbers are operator-configurable and
 * KGOC sets its own.
 */
export const IMMEDIATE_TIER = {
  /** Metal loss as a fraction of the original wall. */
  wallLossFraction: 0.8,
  /** Predicted failure pressure ≤ this × operating pressure. */
  failurePressureRatio: 1.1,
  /** Wall below the minimum required thickness. */
  belowTmin: true,
} as const;

export type ImmediateTier = { wallLossFraction: number; failurePressureRatio: number; belowTmin: boolean };
export type ImmediateTrigger = 'wall_loss' | 'failure_pressure' | 'below_tmin';

/**
 * Predicted failure pressure (bar) for general wall loss: Barlow with flow
 * stress = 1.1 × SMYS on the remaining wall. Screening estimate, not a
 * B31G / RSTRENG defect assessment.
 */
export function failurePressureBar(thicknessMm: number, diameterMm: number, smysMpa: number): number {
  if (!(diameterMm > 0) || !(thicknessMm > 0)) return 0;
  return (2 * 1.1 * smysMpa * thicknessMm) / diameterMm * 10;
}

export interface ImmediateAssessment {
  immediate: boolean;
  triggers: ImmediateTrigger[];
  wallLossFraction: number;
  failurePressureBar: number;
  /** Failure pressure ÷ operating pressure. */
  pressureRatio: number;
}

export function assessImmediate(
  asset: Pick<Asset, 'originalThickness' | 'tMin' | 'diameter' | 'smysMpa' | 'pressure'>,
  currentThickness: number,
  tier: ImmediateTier = IMMEDIATE_TIER,
): ImmediateAssessment {
  const wallLoss = asset.originalThickness > 0 ? Math.max(0, (asset.originalThickness - currentThickness) / asset.originalThickness) : 0;
  const pf = failurePressureBar(currentThickness, asset.diameter, asset.smysMpa);
  const ratio = asset.pressure > 0 ? pf / asset.pressure : Infinity;
  const triggers: ImmediateTrigger[] = [];
  if (wallLoss > tier.wallLossFraction) triggers.push('wall_loss');
  if (ratio <= tier.failurePressureRatio) triggers.push('failure_pressure');
  if (tier.belowTmin && currentThickness < asset.tMin) triggers.push('below_tmin');
  return { immediate: triggers.length > 0, triggers, wallLossFraction: wallLoss, failurePressureBar: pf, pressureRatio: ratio };
}

/* ---------- damage mechanism (API RP 571 names) ---------- */

/** Screening choice of the most likely wall-loss mechanism from the provided parameters. */
export type Mechanism = 'co2' | 'co2_h2s' | 'soil';

export function likelyMechanism(asset: Pick<Asset, 'service'>, internalShareOfLoss: number): Mechanism {
  if (internalShareOfLoss < 0.5) return 'soil';
  return asset.service === 'sour' ? 'co2_h2s' : 'co2';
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
  internalBand: RateBand;
  externalBand: RateBand;
  /** Model rates for the inhibitor availability calculation (mm/yr). */
  uninhibitedRate: number;
  inhibitedRate: number;
  waterCut: number;
  immediate: ImmediateAssessment;
  mechanism: Mechanism;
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
  const ucr = uninhibitedRate(asset);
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
    internalBand: rateBand(governingRate * share),
    externalBand: rateBand(governingRate * (1 - share)),
    uninhibitedRate: ucr,
    inhibitedRate: inhibitedRate(ucr),
    waterCut: asset.waterCut,
    immediate: assessImmediate(asset, currentThickness),
    mechanism: likelyMechanism(asset, share),
  };
}
