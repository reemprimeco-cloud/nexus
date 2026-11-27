/**
 * Connectivity state.
 *
 * `deviceOnline` is the real navigator.onLine. The three flags are a DEMO
 * SIMULATOR: a web app cannot read cellular signal or satellite capability,
 * so the demo lets the presenter switch each channel on/off to walk the SOS
 * fallback chain. A native build would replace these with real probes.
 */
import { useSyncExternalStore } from 'react';

export interface SignalState {
  deviceOnline: boolean;
  /** Simulator: allow the internet channel (when false, behaves as offline). */
  internet: boolean;
  cellular: boolean;
  satellite: boolean;
}

const KEY = 'nexus.signal';
const listeners = new Set<() => void>();

function load(): SignalState {
  const base: SignalState = {
    deviceOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
    internet: true,
    cellular: true,
    satellite: true,
  };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<SignalState>;
      if (typeof v.internet === 'boolean') base.internet = v.internet;
      if (typeof v.cellular === 'boolean') base.cellular = v.cellular;
      if (typeof v.satellite === 'boolean') base.satellite = v.satellite;
    }
  } catch {
    /* defaults */
  }
  return base;
}

let state: SignalState = load();

function set(next: SignalState): void {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify({ internet: next.internet, cellular: next.cellular, satellite: next.satellite }));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  const sync = () => set({ ...state, deviceOnline: navigator.onLine });
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
}

export const getSignal = (): SignalState => state;
export const internetUp = (): boolean => state.deviceOnline && state.internet;
export const anyChannelUp = (): boolean => internetUp() || state.cellular || state.satellite;

export function setSignal(patch: Partial<Pick<SignalState, 'internet' | 'cellular' | 'satellite'>>): void {
  set({ ...state, ...patch });
}

export function subscribeSignal(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSignal(): SignalState & { online: boolean } {
  const s = useSyncExternalStore(subscribeSignal, getSignal, getSignal);
  return { ...s, online: s.deviceOnline && s.internet };
}
