/**
 * Shift presets and Kuwait-time helpers — pure.
 * Kuwait is UTC+3 all year (no daylight saving). Days: 0 = Sunday … 6 = Saturday.
 */
import type { ShiftId } from '../types';

export const KUWAIT_OFFSET_MIN = 180;
const DAY_MS = 86_400_000;

export interface ShiftDef {
  id: ShiftId;
  days: readonly number[];
  /** Minutes after local midnight. `end <= start` means the shift runs past midnight. */
  start: number;
  end: number;
}

export const SHIFTS: Record<ShiftId, ShiftDef> = {
  A: { id: 'A', days: [0, 1, 2, 3, 4], start: 6 * 60, end: 14 * 60 },
  B: { id: 'B', days: [0, 1, 2, 3, 4], start: 14 * 60, end: 22 * 60 },
  C: { id: 'C', days: [0, 1, 2, 3, 4], start: 22 * 60, end: 6 * 60 },
  W: { id: 'W', days: [5, 6], start: 6 * 60, end: 18 * 60 },
  N: { id: 'N', days: [5, 6], start: 18 * 60, end: 6 * 60 },
};
export const SHIFT_IDS = Object.keys(SHIFTS) as ShiftId[];

function kuwaitParts(at: Date) {
  const k = new Date(at.getTime() + KUWAIT_OFFSET_MIN * 60_000);
  return {
    day: k.getUTCDay(),
    minutes: k.getUTCHours() * 60 + k.getUTCMinutes(),
    /** UTC instant of local midnight that starts this Kuwait day. */
    midnight: Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - KUWAIT_OFFSET_MIN * 60_000,
  };
}

/** Start of the shift occurrence that covers `now`, or null when off shift. */
export function currentShiftStart(shift: ShiftDef, now: Date): Date | null {
  const { day, minutes, midnight } = kuwaitParts(now);
  if (shift.end > shift.start) {
    const on = shift.days.includes(day) && minutes >= shift.start && minutes < shift.end;
    return on ? new Date(midnight + shift.start * 60_000) : null;
  }
  // Overnight shift: either the evening part of today or the morning tail of yesterday's.
  if (shift.days.includes(day) && minutes >= shift.start) return new Date(midnight + shift.start * 60_000);
  if (shift.days.includes((day + 6) % 7) && minutes < shift.end) return new Date(midnight - DAY_MS + shift.start * 60_000);
  return null;
}

export const isOnShift = (shift: ShiftDef, now: Date): boolean => currentShiftStart(shift, now) !== null;

/** Calendar day in Kuwait time, "YYYY-MM-DD". */
export function kuwaitDayKey(at: Date | string): string {
  return new Date(new Date(at).getTime() + KUWAIT_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}
