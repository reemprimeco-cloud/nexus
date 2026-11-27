/**
 * Where a technician is during their shift — pure.
 *
 * Positions come from the technician's own device (stored pings). Seeded demo
 * accounts that have no device pings for the current shift get a simulated
 * route between circuits in their field, clearly flagged as simulated.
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
  const total = Math.floor((now.getTime() - shiftStart.getTime()) / 60_000);
  const points: TrailPoint[] = [];
  for (let m = 0; m < total; m += stepMin) points.push(at(m));
  points.push(at(total));
  return points;
}

export function techLive(tech: Technician, assets: readonly Asset[], pings: readonly LocationPing[], now: Date): TechLive {
  const none = { position: null, source: null, trail: [], nearest: null };
  if (!tech.active) return { state: 'disabled', shiftStart: null, ...none };
  const shiftStart = currentShiftStart(SHIFTS[tech.shiftId], now);
  if (!shiftStart) return { state: 'off', shiftStart: null, ...none };

  const fromDevice = pings
    .filter((p) => p.technicianId === tech.id && new Date(p.at) >= shiftStart && new Date(p.at) <= now)
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((p) => ({ lat: p.lat, lng: p.lng, at: p.at }));

  let trail: TrailPoint[] = fromDevice;
  let source: TechLive['source'] = fromDevice.length ? 'device' : null;
  if (!fromDevice.length && tech.demo) {
    trail = demoTrail(tech.id, assets.filter((a) => a.field === tech.field), shiftStart, now);
    source = trail.length ? 'simulated' : null;
  }
  const position = trail[trail.length - 1] ?? null;
  let nearest: TechLive['nearest'] = null;
  if (position) {
    for (const a of assets) {
      const km = haversineKm(position, a);
      if (!nearest || km < nearest.km) nearest = { id: a.id, km };
    }
  }
  return { state: 'on', shiftStart, position, source, trail, nearest };
}
