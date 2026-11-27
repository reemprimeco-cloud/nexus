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
import type { Alert, Dosing, Reading, SosEvent } from '../types';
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

export async function bootstrap(): Promise<void> {
  await repo.init();
  await recomputeAlerts();
}

export async function submitReading(input: NewReading): Promise<Reading> {
  const reading = await repo.addReading(input);
  await recomputeAlerts();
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
export async function triggerSos(): Promise<SosEvent> {
  const fix = await bestFix(4000);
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
