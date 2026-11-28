/** Domain types shared by the data layer, the corrosion engine and the UI. */

export type FieldName = 'Wafra' | 'Khafji';
export type Service = 'sour' | 'sweet';
/** External coating condition: A = intact … D = failed / disbonded. */
export type CoatingGrade = 'A' | 'B' | 'C' | 'D';
export type SoilType = 'sand' | 'gravel' | 'sabkha' | 'marine';
export type SyncState = 'pending' | 'synced';
export type Severity = 'critical' | 'warning';
export type CircuitStatus = Severity | 'healthy';
export type Role = 'technician' | 'manager';

export interface Asset {
  id: string;
  field: FieldName;
  /** Line-pipe grade, e.g. "API 5L X52". */
  material: string;
  /** Specified minimum yield strength (MPa) of the grade. */
  smysMpa: number;
  /** Outside diameter (mm). */
  diameter: number;
  /** Nominal wall thickness at installation (mm). */
  originalThickness: number;
  /** Minimum required wall thickness from design pressure (mm). */
  tMin: number;
  service: Service;
  /** Water cut (%). */
  waterCut: number;
  /** H2S in the gas phase (ppm). */
  h2s: number;
  /** CO2 (mol %). */
  co2: number;
  /** Design pressure (bar). */
  pressure: number;
  /** Operating temperature (°C). */
  temp: number;
  soil: SoilType;
  /** ISO date the circuit entered service. */
  installDate: string;
  lat: number;
  lng: number;
}

export interface Reading {
  id: string;
  assetId: string;
  /** ISO timestamp of the inspection. */
  date: string;
  /** UT wall thickness (mm). */
  thickness: number;
  coatingGrade: CoatingGrade;
  /** Pipe-to-soil potential vs Cu/CuSO4 (mV, negative). */
  cpReading: number;
  syncState: SyncState;
  lat: number | null;
  lng: number | null;
  /** GPS accuracy in metres, when stamped on device. */
  accuracy: number | null;
  /** 'seed' = synthetic history, 'field' = entered in the field. */
  source: 'seed' | 'field';
  /** Employee ID of the technician who took the reading (field readings only). */
  technicianId: string | null;
}

export type FlowUnit = 'm3d' | 'bbld' | 'Ld';
/** Which volume the target ppm is quoted against. */
export type PpmBasis = 'total' | 'water';

export interface Dosing {
  assetId: string;
  /** Fluid flow rate, in `flowUnit`. */
  flowRate: number;
  flowUnit: FlowUnit;
  /** Target inhibitor concentration (ppm v/v). */
  targetPpm: number;
  ppmBasis: PpmBasis;
  /** Active-ingredient fraction of the inhibitor product (0–1]. */
  activeFraction: number;
  /** Inhibitor product actually injected (L/day). */
  injectedLpd: number;
}

export type AlertReason =
  | 'immediate_condition'
  | 'dosing_stopped'
  | 'near_tmin'
  | 'rate_spike'
  | 'inspection_overdue'
  | 'dosing_deficit';

export interface Alert {
  /** `${assetId}:${reason}` — one alert per circuit per reason. */
  id: string;
  assetId: string;
  severity: Severity;
  reason: AlertReason;
  /** The numbers behind the alert (rendered by the UI in either language). */
  params: Record<string, number>;
  createdAt: string;
}

export type SosChannel = 'api' | 'sms' | 'satellite';
/** api → delivered, sms → submitted, satellite → transmitted, none → queued. */
export type SosStatus = 'delivered' | 'submitted' | 'transmitted' | 'queued';
/** 'simulated' = demo account's simulated route (same on every device). */
export type LocationSource = 'gps' | 'last-known' | 'simulated' | 'none';

export interface SosEvent {
  id: string;
  createdAt: string;
  updatedAt: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  locationSource: LocationSource;
  /** When the location fix itself was taken. */
  locationAt: string | null;
  channel: SosChannel | null;
  status: SosStatus;
  attempts: number;
  reference: string | null;
}

/** Shift presets (Kuwait time). See src/lib/shift.ts. */
export type ShiftId = 'A' | 'B' | 'C' | 'W' | 'N';

export interface Technician {
  /** Employee ID — 6 digits, also the sign-in username. */
  id: string;
  name: string;
  /** Kuwaiti mobile, 8 digits without +965. */
  phone: string | null;
  field: FieldName;
  shiftId: ShiftId;
  /** Readings expected per calendar month. */
  monthlyTarget: number;
  active: boolean;
  /** PBKDF2-SHA256, base64. The plain password is never stored. */
  passwordHash: string;
  passwordSalt: string;
  /** Seeded demo account: its position is simulated when no device has reported one. */
  demo: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A position reported by a technician's device during their shift. */
export interface LocationPing {
  id: string;
  technicianId: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  at: string;
}

export type ReportType = 'weekly' | 'emergency';
/** manual = pulled by a manager · escalation = "Escalate" on a critical alert · auto = immediate-action condition detected. */
export type ReportTrigger = 'manual' | 'escalation' | 'auto';

/** Generated report — an immutable, append-only record (API RP 580 auditability). */
export interface ReportRecord {
  /** KGOC-COR-WR-YYYY-NNN or KGOC-COR-EMG-YYYY-NNN. */
  docNumber: string;
  type: ReportType;
  trigger: ReportTrigger;
  generatedAt: string;
  /** Employee ID of the user, or "system" for automatic reports. */
  generatedBy: string;
  circuitIds: string[];
  /** For emergencies: when the condition was recorded. */
  eventAt: string | null;
  /** Dedupe key for automatic emergency reports (circuit + reading). */
  triggerKey: string | null;
  /** SHA-256 of the PDF bytes (hex). */
  sha256: string;
  pages: number;
  pdf: Blob;
}

/** Cached / queued AI explanation for one alert state. */
export interface ExplanationRecord {
  /** alert id + payload hash + language */
  key: string;
  alertId: string;
  lang: 'ar' | 'en';
  status: 'queued' | 'ready';
  /** JSON of the computed payload the explanation is for. */
  payloadJson: string;
  resultJson: string | null;
  model: string | null;
  createdAt: string;
  updatedAt: string;
}
