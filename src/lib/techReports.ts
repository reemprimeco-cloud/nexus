/** Per-technician report figures — pure. */
import type { CircuitStatus, Reading } from '../types';
import { kuwaitDayKey } from './shift';

const DAY_MS = 86_400_000;

export interface TechStats {
  monthCount: number;
  weekCount: number;
  todayCount: number;
  /** Distinct circuits inspected this month. */
  circuits: number;
  /** Circuits inspected this month that are now critical / warning. */
  critical: number;
  warning: number;
  pending: number;
  lastReadingAt: string | null;
  /** Readings per Kuwait day, oldest first, ending today. */
  daily: Array<{ day: string; count: number }>;
  target: number;
  /** monthCount / target, 0–∞. */
  progress: number;
}

export function techStats(
  techId: string,
  target: number,
  readings: readonly Reading[],
  statusOf: ReadonlyMap<string, CircuitStatus>,
  now: Date,
  days = 14,
): TechStats {
  const mine = readings.filter((r) => r.technicianId === techId);
  const today = kuwaitDayKey(now);
  const month = today.slice(0, 7);
  const weekStart = now.getTime() - 7 * DAY_MS;

  const thisMonth = mine.filter((r) => kuwaitDayKey(r.date).slice(0, 7) === month && new Date(r.date) <= now);
  const circuits = new Set(thisMonth.map((r) => r.assetId));
  let critical = 0;
  let warning = 0;
  for (const id of circuits) {
    const s = statusOf.get(id);
    if (s === 'critical') critical++;
    else if (s === 'warning') warning++;
  }

  const perDay = new Map<string, number>();
  for (const r of mine) perDay.set(kuwaitDayKey(r.date), (perDay.get(kuwaitDayKey(r.date)) ?? 0) + 1);
  const daily = Array.from({ length: days }, (_, i) => {
    const day = kuwaitDayKey(new Date(now.getTime() - (days - 1 - i) * DAY_MS));
    return { day, count: perDay.get(day) ?? 0 };
  });

  const last = mine.reduce<string | null>((acc, r) => (acc === null || r.date > acc ? r.date : acc), null);
  return {
    monthCount: thisMonth.length,
    weekCount: mine.filter((r) => {
      const t = new Date(r.date).getTime();
      return t > weekStart && t <= now.getTime();
    }).length,
    todayCount: perDay.get(today) ?? 0,
    circuits: circuits.size,
    critical,
    warning,
    pending: mine.filter((r) => r.syncState === 'pending').length,
    lastReadingAt: last,
    daily,
    target,
    progress: target > 0 ? thisMonth.length / target : 0,
  };
}
