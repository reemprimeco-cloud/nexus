/**
 * Application services — the only place that mutates data. Every mutation
 * re-evaluates the early-warning rules, so alerts flip live.
 */
import { repo, type NewReading } from '../data';
import { evaluateCircuit } from '../lib/alerts';
import { analyzeCircuit } from '../lib/corrosion';
import { bestFix } from '../lib/geo';
import { sendSOS, type SosPayload, type SosResult } from '../lib/sos';
import { anyChannelUp, internetUp } from '../state/signal';
import { requestFix, type GeoFix } from '../lib/geo';
import { PASSWORD_MIN, hashPassword, verifyPassword } from '../lib/password';
import { isOnShift, SHIFTS } from '../lib/shift';
import { DEMO_MANAGER } from '../state/demoAuth';
import type { Alert, Dosing, FieldName, Reading, Role, ShiftId, SosEvent, Technician } from '../types';
import { stubTransports } from './sosTransports';

let alertRun: Promise<void> = Promise.resolve();

/** Re-evaluate every circuit against the thresholds and replace the alerts table. */
export function recomputeAlerts(now: Date = new Date()): Promise<void> {
  // Serialised so overlapping writes cannot interleave their results.
  alertRun = alertRun.catch(() => undefined).then(async () => {
    const [assets, readings, dosing, existing] = await Promise.all([
      repo.listAssets(), repo.listReadings(), repo.listDosing(), repo.listAlerts(),
    ]);
    const byAsset = new Map<string, Reading[]>();
    for (const r of readings) {
      const list = byAsset.get(r.assetId);
      if (list) list.push(r);
      else byAsset.set(r.assetId, [r]);
    }
    const dosingBy = new Map(dosing.map((d) => [d.assetId, d]));
    const createdAt = new Map(existing.map((a) => [a.id, a.createdAt]));
    const stamp = now.toISOString();

    const next: Alert[] = [];
    for (const asset of assets) {
      const drafts = evaluateCircuit(analyzeCircuit(asset, byAsset.get(asset.id) ?? []), dosingBy.get(asset.id), now);
      for (const d of drafts) next.push({ ...d, createdAt: createdAt.get(d.id) ?? stamp });
    }

    const same =
      next.length === existing.length &&
      next.every((a) => {
        const prev = existing.find((e) => e.id === a.id);
        return prev !== undefined && prev.severity === a.severity && JSON.stringify(prev.params) === JSON.stringify(a.params);
      });
    if (!same) await repo.replaceAlerts(next);
  });
  return alertRun;
}

async function bootstrap(): Promise<void> {
  await repo.init();
  await recomputeAlerts();
}

let ready: Promise<void> | null = null;

/** Opens and seeds the store once; safe to call from anywhere. */
export function ensureReady(): Promise<void> {
  if (!ready) {
    ready = bootstrap().catch((e: unknown) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

/* ---------- sign-in ---------- */

export type SignInResult = { ok: true; role: Role; id: string } | { ok: false; reason: 'invalid' | 'disabled' };

export async function signInWith(employeeId: string, password: string): Promise<SignInResult> {
  const id = employeeId.trim();
  if (id === DEMO_MANAGER.employeeId && password === DEMO_MANAGER.password) return { ok: true, role: 'manager', id };
  await ensureReady();
  const tech = await repo.getTechnician(id);
  if (!tech || !(await verifyPassword(password, tech.passwordHash, tech.passwordSalt))) return { ok: false, reason: 'invalid' };
  // Only reveal that an account is disabled once the password is right.
  if (!tech.active) return { ok: false, reason: 'disabled' };
  return { ok: true, role: 'technician', id };
}

/* ---------- technician accounts (manager) ---------- */

export interface TechnicianInput {
  id: string;
  name: string;
  phone: string | null;
  field: FieldName;
  shiftId: ShiftId;
  monthlyTarget: number;
  active: boolean;
  /** Required for a new account; empty keeps the current password. */
  password: string;
}

export async function saveTechnicianAccount(input: TechnicianInput, isNew: boolean): Promise<'ok' | 'duplicate'> {
  const existing = await repo.getTechnician(input.id);
  if (isNew && existing) return 'duplicate';
  if (!isNew && !existing) throw new Error(`Unknown technician ${input.id}`);
  if ((isNew || input.password) && input.password.length < PASSWORD_MIN) throw new Error('Password too short');
  const now = new Date().toISOString();
  const secret = input.password ? await hashPassword(input.password) : null;
  const { password: _omit, ...fields } = input;
  void _omit;
  await repo.saveTechnician({
    ...fields,
    passwordHash: secret?.hash ?? existing!.passwordHash,
    passwordSalt: secret?.salt ?? existing!.passwordSalt,
    demo: existing?.demo ?? false,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  });
  return 'ok';
}

export async function setTechnicianActive(tech: Technician, active: boolean): Promise<void> {
  await repo.saveTechnician({ ...tech, active, updatedAt: new Date().toISOString() });
}

/* ---------- location during shift ---------- */

/** Records one GPS position for the signed-in technician — only while on shift. */
export async function recordShiftPing(tech: Technician, now: Date = new Date()): Promise<boolean> {
  // Demo accounts use the simulated route, so they never share the device's real position.
  if (tech.demo || !tech.active || !isOnShift(SHIFTS[tech.shiftId], now)) return false;
  try {
    const fix = await requestFix(8000);
    await repo.addPing({ technicianId: tech.id, lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, at: fix.timestamp });
    return true;
  } catch {
    return false; // no permission / no fix — nothing is shared
  }
}

export async function submitReading(input: NewReading): Promise<Reading> {
  const reading = await repo.addReading(input);
  await recomputeAlerts();
  // An immediate-action condition fires its emergency report right away (in
  // the background — the reading is already saved).
  void import('./reports').then((m) => m.checkEmergencies()).catch(() => undefined);
  return reading;
}

export async function saveDosing(dosing: Dosing): Promise<void> {
  await repo.saveDosing(dosing);
  await recomputeAlerts();
}

export async function resetDemo(): Promise<void> {
  await repo.reset();
  await recomputeAlerts();
}

/** Stubbed sync: flips pending readings to synced when the internet is up. */
export async function syncPending(): Promise<number> {
  if (!internetUp()) return 0;
  const pending = (await repo.listReadings()).filter((r) => r.syncState === 'pending');
  if (pending.length === 0) return 0;
  await new Promise<void>((r) => setTimeout(r, 700)); // stand-in for the upload round-trip
  if (!internetUp()) return 0;
  await repo.markReadingsSynced(pending.map((r) => r.id));
  return pending.length;
}

const sosId = () => `sos-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function toEvent(payload: SosPayload, result: SosResult, attempts: number): SosEvent {
  return {
    ...payload,
    updatedAt: new Date().toISOString(),
    channel: result.channel,
    status: result.status,
    attempts,
    reference: result.reference,
  };
}

/** Trigger an SOS: GPS → walk the channel chain → persist the outcome. */
export async function triggerSos(override?: GeoFix | null): Promise<SosEvent> {
  // A demo account on shift sends its simulated position; otherwise the device GPS.
  const fix = override !== undefined ? override : await bestFix(4000);
  const payload: SosPayload = {
    id: sosId(),
    createdAt: new Date().toISOString(),
    lat: fix?.lat ?? null,
    lng: fix?.lng ?? null,
    accuracy: fix?.accuracy ?? null,
    locationSource: fix?.source ?? 'none',
    locationAt: fix?.timestamp ?? null,
  };
  const result = await sendSOS(payload, stubTransports);
  const event = toEvent(payload, result, 1);
  await repo.saveSos(event);
  return event;
}

let retrying = false;

/** Retry queued SOS events once any channel is back (refreshing GPS first). */
export async function retryQueuedSos(): Promise<number> {
  if (retrying || !anyChannelUp()) return 0;
  retrying = true;
  try {
    const queued = (await repo.listSos()).filter((e) => e.status === 'queued');
    if (queued.length === 0) return 0;
    const fix = await bestFix(3000);
    let sent = 0;
    for (const e of queued) {
      const payload: SosPayload = {
        id: e.id,
        createdAt: e.createdAt,
        lat: fix?.lat ?? e.lat,
        lng: fix?.lng ?? e.lng,
        accuracy: fix?.accuracy ?? e.accuracy,
        locationSource: fix?.source ?? e.locationSource,
        locationAt: fix?.timestamp ?? e.locationAt,
      };
      const result = await sendSOS(payload, stubTransports);
      await repo.saveSos(toEvent(payload, result, e.attempts + 1));
      if (result.status !== 'queued') sent++;
    }
    return sent;
  } finally {
    retrying = false;
  }
}
