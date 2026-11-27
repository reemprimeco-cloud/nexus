/** GPS helpers. Geolocation needs no network — the fix comes from the device GNSS chip. */
import type { LocationSource } from '../types';

export interface GeoFix {
  lat: number;
  lng: number;
  /** Accuracy radius in metres. */
  accuracy: number | null;
  /** ISO time the fix was taken. */
  timestamp: string;
  source: Exclude<LocationSource, 'none'>;
}

export type GeoErrorCode = 'unsupported' | 'denied' | 'unavailable' | 'timeout';

export class GeoError extends Error {
  constructor(public code: GeoErrorCode) {
    super(code);
  }
}

const KEY = 'nexus.lastFix';

export function lastKnownFix(): GeoFix | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<GeoFix>;
    if (typeof v.lat !== 'number' || typeof v.lng !== 'number' || typeof v.timestamp !== 'string') return null;
    return { lat: v.lat, lng: v.lng, accuracy: typeof v.accuracy === 'number' ? v.accuracy : null, timestamp: v.timestamp, source: 'last-known' };
  } catch {
    return null;
  }
}

/** Ask the device for a fresh fix. Rejects with a GeoError. */
export function requestFix(timeoutMs = 8000): Promise<GeoFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new GeoError('unsupported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const fix: GeoFix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          timestamp: new Date(pos.timestamp).toISOString(),
          source: 'gps',
        };
        try {
          localStorage.setItem(KEY, JSON.stringify(fix));
        } catch {
          /* storage full / blocked — the fix is still returned */
        }
        resolve(fix);
      },
      (err) => reject(new GeoError(err.code === err.PERMISSION_DENIED ? 'denied' : err.code === err.TIMEOUT ? 'timeout' : 'unavailable')),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30_000 },
    );
  });
}

/** Fresh fix if possible, otherwise the last known one, otherwise null. Never throws. */
export async function bestFix(timeoutMs = 5000): Promise<GeoFix | null> {
  try {
    return await requestFix(timeoutMs);
  } catch {
    return lastKnownFix();
  }
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial compass bearing from a to b, in degrees clockwise from north (0–360). */
export function bearingDeg(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export const COMPASS_POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type CompassPoint = (typeof COMPASS_POINTS)[number];

/** Nearest of the eight compass points for a bearing. */
export function compassPoint(bearing: number): CompassPoint {
  return COMPASS_POINTS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]!;
}

/** Follow the device position while a screen is open. Returns a stop function. Needs no network. */
export function watchFix(onFix: (fix: GeoFix) => void): () => void {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return () => undefined;
  const id = navigator.geolocation.watchPosition(
    (pos) => {
      const fix: GeoFix = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
        timestamp: new Date(pos.timestamp).toISOString(),
        source: 'gps',
      };
      try {
        localStorage.setItem(KEY, JSON.stringify(fix));
      } catch {
        /* ignore */
      }
      onFix(fix);
    },
    () => undefined,
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}
