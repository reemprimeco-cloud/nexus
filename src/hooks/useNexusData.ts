/** Live view of the on-device store, shared by every screen. */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { repo } from '../data';
import { prioritize, statusFromAlerts } from '../lib/alerts';
import { analyzeCircuit, doseInput, dosingStatus, sortReadings, type CircuitAnalysis, type DosingResult } from '../lib/corrosion';
import { processExplanationQueue } from '../services/analyst';
import { ensureReady, recomputeAlerts, retryQueuedSos, syncPending } from '../services/nexus';
import { subscribeSignal } from '../state/signal';
import type { Alert, Asset, CircuitStatus, Dosing, LocationPing, Reading, ReportRecord, SosEvent, Technician } from '../types';

interface Snapshot {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  assets: Asset[];
  readings: Reading[];
  dosing: Dosing[];
  alerts: Alert[];
  sos: SosEvent[];
  reports: ReportRecord[];
  technicians: Technician[];
  pings: LocationPing[];
}

let snapshot: Snapshot = { status: 'loading', error: null, assets: [], readings: [], dosing: [], alerts: [], sos: [], reports: [], technicians: [], pings: [] };
const listeners = new Set<() => void>();
let started = false;

function publish(next: Snapshot): void {
  snapshot = next;
  listeners.forEach((l) => l());
}

async function reload(): Promise<void> {
  try {
    const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const [assets, readings, dosing, alerts, sos, technicians, pings, reports] = await Promise.all([
      repo.listAssets(), repo.listReadings(), repo.listDosing(), repo.listAlerts(), repo.listSos(),
      repo.listTechnicians(), repo.listPings(since), repo.listReports(),
    ]);
    publish({ status: 'ready', error: null, assets, readings, dosing, alerts, sos, reports, technicians, pings });
  } catch (e) {
    publish({ ...snapshot, status: 'error', error: e instanceof Error ? e.message : String(e) });
  }
}

function start(): void {
  if (started) return;
  started = true;
  repo.subscribe(() => void reload());
  ensureReady()
    .then(reload)
    .catch((e: unknown) => publish({ ...snapshot, status: 'error', error: e instanceof Error ? e.message : String(e) }));
}

export function retryBootstrap(): void {
  started = false;
  publish({ ...snapshot, status: 'loading', error: null });
  start();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const get = () => snapshot;

export interface CircuitView {
  asset: Asset;
  /** Oldest → newest. */
  readings: Reading[];
  dosing: Dosing | undefined;
  dose: DosingResult | null;
  analysis: CircuitAnalysis;
  alerts: Alert[];
  status: CircuitStatus;
}

export function useNexusData() {
  useEffect(start, []);
  const snap = useSyncExternalStore(subscribe, get, get);

  const circuits = useMemo<CircuitView[]>(() => {
    const readingsBy = new Map<string, Reading[]>();
    for (const r of snap.readings) {
      const list = readingsBy.get(r.assetId);
      if (list) list.push(r);
      else readingsBy.set(r.assetId, [r]);
    }
    const alertsBy = new Map<string, Alert[]>();
    for (const a of snap.alerts) {
      const list = alertsBy.get(a.assetId);
      if (list) list.push(a);
      else alertsBy.set(a.assetId, [a]);
    }
    const dosingBy = new Map(snap.dosing.map((d) => [d.assetId, d]));
    return snap.assets.map((asset) => {
      const readings = sortReadings(readingsBy.get(asset.id) ?? []);
      const dosing = dosingBy.get(asset.id);
      const alerts = prioritize(alertsBy.get(asset.id) ?? []);
      return {
        asset,
        readings,
        dosing,
        dose: dosing ? dosingStatus(doseInput(dosing, asset.waterCut), dosing.injectedLpd) : null,
        analysis: analyzeCircuit(asset, readings),
        alerts,
        status: statusFromAlerts(alerts),
      };
    });
  }, [snap.assets, snap.readings, snap.dosing, snap.alerts]);

  const alerts = useMemo(() => prioritize(snap.alerts), [snap.alerts]);
  const pendingCount = useMemo(() => snap.readings.filter((r) => r.syncState === 'pending').length, [snap.readings]);

  return {
    status: snap.status, error: snap.error, circuits, alerts, sos: snap.sos, readings: snap.readings, pendingCount,
    technicians: snap.technicians, pings: snap.pings, reports: snap.reports,
  };
}

/** Background duties: sync + SOS retry when a channel returns, periodic alert re-evaluation. */
export function useBackgroundTasks(): void {
  useEffect(() => {
    const run = () => {
      void syncPending().catch(() => undefined);
      void retryQueuedSos().catch(() => undefined);
      void processExplanationQueue().catch(() => undefined);
    };
    const unsubscribe = subscribeSignal(run);
    const fast = window.setInterval(run, 20_000);
    const slow = window.setInterval(() => void recomputeAlerts().catch(() => undefined), 60_000);
    run();
    return () => {
      unsubscribe();
      window.clearInterval(fast);
      window.clearInterval(slow);
    };
  }, []);
}
