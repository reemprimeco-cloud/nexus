/**
 * Where a technician is during their shift — pure.
 *
 * Demo accounts always get a simulated route between circuits in their field.
 * It is computed from the clock alone, so the technician's own screen and the
 * manager's screen show the same position at the same moment on any device.
 * Other accounts use the positions their device reported (stored pings).
 * Outside the shift nothing is returned: location is shown during working
 * hours only.
 */
import type { Asset, LocationPing, Technician } from '../types';
import { haversineKm } from './geo';
import { currentShiftStart, SHIFTS } from './shift';

export interface TrailPoint {
  lat: number;
  lng: number;
  at: string;
}

export interface TechLive {
  state: 'disabled' | 'off' | 'on';
  shiftStart: Date | null;
  position: TrailPoint | null;
  source: 'device' | 'simulated' | null;
  trail: TrailPoint[];
  nearest: { id: string; km: number } | null;
}

const DWELL_MIN = 35;
const TRAVEL_MIN = 20;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic demo route: inspect a circuit, drive to the next, repeat. */
export function demoTrail(techId: string, sites: readonly Asset[], shiftStart: Date, now: Date, stepMin = 10): TrailPoint[] {
  if (sites.length === 0 || now < shiftStart) return [];
  const route = [...sites].sort((a, b) => hash(techId + a.id) - hash(techId + b.id)).slice(0, 14);
  const leg = DWELL_MIN + TRAVEL_MIN;
  const at = (min: number): TrailPoint => {
    const i = Math.floor(min / leg) % route.length;
    const within = min % leg;
    const from = route[i]!;
    const to = route[(i + 1) % route.length]!;
    const f = within < DWELL_MIN ? 0 : (within - DWELL_MIN) / TRAVEL_MIN;
    // ~20 m of movement around the site while inspecting
    const j = within < DWELL_MIN ? ((hash(`${techId}${i}${Math.floor(within / 5)}`) % 1000) / 1000 - 0.5) * 0.0004 : 0;
    return {
      lat: from.lat + (to.lat - from.lat) * f + j,
      lng: from.lng + (to.lng - from.lng) * f - j,
      at: new Date(shiftStart.getTime() + min * 60_000).toISOString(),
    };
  };
  // Fractional minutes so the current point moves continuously ("live").
  const total = (now.getTime() - shiftStart.getTime()) / 60_000;
  const points: TrailPoint[] = [];
  for (let m = 0; m < total; m += stepMin) points.push(at(m));
  const current = at(total);
  current.at = now.toISOString();
  points.push(current);
  return points;
}

export function techLive(tech: Technician, assets: readonly Asset[], pings: readonly LocationPing[], now: Date): TechLive {
  const none = { position: null, source: null, trail: [], nearest: null };
  if (!tech.active) return { state: 'disabled', shiftStart: null, ...none };
  const shiftStart = currentShiftStart(SHIFTS[tech.shiftId], now);
  if (!shiftStart) return { state: 'off', shiftStart: null, ...none };

  if (tech.demo) {
    const trail = demoTrail(tech.id, assets.filter((a) => a.field === tech.field), shiftStart, now);
    const position = trail[trail.length - 1] ?? null;
    return { state: 'on', shiftStart, position, source: position ? 'simulated' : null, trail, nearest: nearestCircuit(position, assets) };
  }

  const fromDevice = pings
    .filter((p) => p.technicianId === tech.id && new Date(p.at) >= shiftStart && new Date(p.at) <= now)
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((p) => ({ lat: p.lat, lng: p.lng, at: p.at }));

  const position = fromDevice[fromDevice.length - 1] ?? null;
  return { state: 'on', shiftStart, position, source: position ? 'device' : null, trail: fromDevice, nearest: nearestCircuit(position, assets) };
}

function nearestCircuit(position: TrailPoint | null, assets: readonly Asset[]): TechLive['nearest'] {
  if (!position) return null;
  let nearest: TechLive['nearest'] = null;
  for (const a of assets) {
    const km = haversineKm(position, a);
    if (!nearest || km < nearest.km) nearest = { id: a.id, km };
  }
  return nearest;
}
