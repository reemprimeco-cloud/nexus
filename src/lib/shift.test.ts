import { describe, expect, it } from 'vitest';
import { currentShiftStart, isOnShift, kuwaitDayKey, SHIFTS } from './shift';

// 27 Nov 2026 is a Friday; 26 Nov a Thursday; 29 Nov a Sunday. Times are UTC (Kuwait = UTC+3).
const at = (iso: string) => new Date(iso);

describe('shifts (Kuwait time)', () => {
  it('morning shift: Sun–Thu 06:00–14:00 local', () => {
    expect(isOnShift(SHIFTS.A, at('2026-11-26T03:00:00Z'))).toBe(true); // Thu 06:00
    expect(isOnShift(SHIFTS.A, at('2026-11-26T10:59:00Z'))).toBe(true); // Thu 13:59
    expect(isOnShift(SHIFTS.A, at('2026-11-26T11:00:00Z'))).toBe(false); // Thu 14:00
    expect(isOnShift(SHIFTS.A, at('2026-11-27T05:00:00Z'))).toBe(false); // Friday
    expect(currentShiftStart(SHIFTS.A, at('2026-11-26T08:00:00Z'))?.toISOString()).toBe('2026-11-26T03:00:00.000Z');
  });
  it('night shift runs past midnight and belongs to the day it started', () => {
    expect(isOnShift(SHIFTS.C, at('2026-11-26T20:00:00Z'))).toBe(true); // Thu 23:00
    expect(isOnShift(SHIFTS.C, at('2026-11-27T01:00:00Z'))).toBe(true); // Fri 04:00, Thursday's shift
    expect(currentShiftStart(SHIFTS.C, at('2026-11-27T01:00:00Z'))?.toISOString()).toBe('2026-11-26T19:00:00.000Z');
    expect(isOnShift(SHIFTS.C, at('2026-11-27T20:00:00Z'))).toBe(false); // Fri 23:00 — not a working night
    expect(isOnShift(SHIFTS.C, at('2026-11-29T01:00:00Z'))).toBe(false); // Sun 04:00 — Saturday night is off
  });
  it('weekend shifts: day Fri–Sat 06:00–18:00, night Fri–Sat 18:00–06:00', () => {
    expect(isOnShift(SHIFTS.W, at('2026-11-27T09:00:00Z'))).toBe(true); // Fri 12:00
    expect(isOnShift(SHIFTS.W, at('2026-11-26T09:00:00Z'))).toBe(false); // Thu
    expect(isOnShift(SHIFTS.N, at('2026-11-27T17:00:00Z'))).toBe(true); // Fri 20:00
    expect(isOnShift(SHIFTS.N, at('2026-11-29T00:00:00Z'))).toBe(true); // Sun 03:00, Saturday's night
    expect(isOnShift(SHIFTS.N, at('2026-11-29T04:00:00Z'))).toBe(false); // Sun 07:00
  });
  it('day key follows Kuwait midnight', () => {
    expect(kuwaitDayKey('2026-11-26T20:59:00Z')).toBe('2026-11-26');
    expect(kuwaitDayKey('2026-11-26T21:00:00Z')).toBe('2026-11-27');
  });
});
