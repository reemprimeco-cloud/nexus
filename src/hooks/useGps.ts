import { useCallback, useEffect, useState } from 'react';
import { GeoError, lastKnownFix, requestFix, type GeoErrorCode, type GeoFix } from '../lib/geo';

export interface GpsState {
  fix: GeoFix | null;
  locating: boolean;
  error: GeoErrorCode | null;
  refresh: () => Promise<GeoFix | null>;
  setFix: (fix: GeoFix | null) => void;
  /** True when `fix` is a demo account's simulated position rather than the device GPS. */
  simulated?: boolean;
}

/** Device position with last-known fallback. Works with the network off. */
export function useGps(auto = true): GpsState {
  const [fix, setFix] = useState<GeoFix | null>(() => lastKnownFix());
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<GeoErrorCode | null>(null);

  const refresh = useCallback(async () => {
    setLocating(true);
    setError(null);
    try {
      const next = await requestFix();
      setFix(next);
      return next;
    } catch (e) {
      setError(e instanceof GeoError ? e.code : 'unavailable');
      const fallback = lastKnownFix();
      if (fallback) setFix(fallback);
      return fallback;
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    if (auto) void refresh();
  }, [auto, refresh]);

  return { fix, locating, error, refresh, setFix };
}
