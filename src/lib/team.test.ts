import { describe, expect, it } from 'vitest';
import { demoTrail, techLive } from './techLive';
import { techStats } from './techReports';
import type { Asset, LocationPing, Reading, Technician } from '../types';

const asset = (id: string, lat: number, lng: number): Asset => ({
  id, field: 'Wafra', material: 'API 5L X52', smysMpa: 359, diameter: 273.1, originalThickness: 9, tMin: 5,
  service: 'sweet', waterCut: 40, h2s: 10, co2: 2, pressure: 60, temp: 50, soil: 'sand', installDate: '2015-01-01T00:00:00Z', lat, lng,
});
const sites = [asset('WF-1', 28.6, 47.9), asset('WF-2', 28.62, 47.93), asset('WF-3', 28.58, 47.95)];
const tech: Technician = {
  id: '100001', name: 'Test', phone: null, field: 'Wafra', shiftId: 'A', monthlyTarget: 10, active: true,
  passwordHash: 'x', passwordSalt: 'y', demo: true, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
};
const reading = (id: string, assetId: string, date: string, techId: string | null = '100001', pending = false): Reading => ({
  id, assetId, date, thickness: 8, coatingGrade: 'B', cpReading: -900, syncState: pending ? 'pending' : 'synced',
  lat: null, lng: null, accuracy: null, source: 'field', technicianId: techId,
});
const thu0800 = new Date('2026-11-26T05:00:00Z'); // Thursday 08:00 Kuwait

describe('technician location (shift only)', () => {
  it('shows nothing outside the shift and for disabled accounts', () => {
    expect(techLive(tech, sites, [], new Date('2026-11-26T12:00:00Z')).state).toBe('off'); // Thu 15:00
    expect(techLive({ ...tech, active: false }, sites, [], thu0800).state).toBe('disabled');
    expect(techLive(tech, sites, [], new Date('2026-11-26T12:00:00Z')).position).toBeNull();
  });
  it('prefers device pings from the current shift', () => {
    const pings: LocationPing[] = [
      { id: 'a', technicianId: '100001', lat: 28.61, lng: 47.91, accuracy: 5, at: '2026-11-26T04:00:00Z' },
      { id: 'b', technicianId: '100001', lat: 28.6201, lng: 47.9301, accuracy: 5, at: '2026-11-26T04:50:00Z' },
      { id: 'old', technicianId: '100001', lat: 1, lng: 1, accuracy: 5, at: '2026-11-25T10:00:00Z' }, // previous shift
    ];
    const live = techLive({ ...tech, demo: false }, sites, pings, thu0800);
    expect(live.source).toBe('device');
    expect(live.trail).toHaveLength(2);
    expect(live.nearest?.id).toBe('WF-2');
  });
  it('simulates a deterministic route for demo accounts without pings', () => {
    const live = techLive(tech, sites, [], thu0800);
    expect(live.source).toBe('simulated');
    expect(live.trail.length).toBeGreaterThan(10);
    expect(demoTrail(tech.id, sites, new Date('2026-11-26T03:00:00Z'), thu0800)).toEqual(live.trail);
    expect(techLive({ ...tech, demo: false }, sites, [], thu0800).position).toBeNull();
  });
  it('demo position is a pure function of time: same answer on every device, moving continuously', () => {
    const a = techLive(tech, sites, [], new Date('2026-11-26T05:50:00Z'));
    const b = techLive(tech, sites, [], new Date('2026-11-26T05:50:00Z'));
    expect(a.position).toEqual(b.position);
    const later = techLive(tech, sites, [], new Date('2026-11-26T05:50:20Z')); // 20 s later, mid-drive
    expect(later.position).not.toEqual(a.position);
    expect(later.position?.at).toBe('2026-11-26T05:50:20.000Z');
  });
});

describe('technician report', () => {
  const readings = [
    reading('1', 'WF-1', '2026-11-26T05:00:00Z'),
    reading('2', 'WF-2', '2026-11-25T06:00:00Z', '100001', true),
    reading('3', 'WF-1', '2026-11-10T06:00:00Z'),
    reading('4', 'WF-3', '2026-10-30T06:00:00Z'), // last month
    reading('5', 'WF-3', '2026-11-26T05:30:00Z', '100002'), // someone else
  ];
  const status = new Map([['WF-1', 'healthy'], ['WF-2', 'warning'], ['WF-3', 'critical']] as const);
  it('counts month, week, today, circuits, findings and progress', () => {
    const s = techStats('100001', 10, readings, status, thu0800);
    expect(s).toMatchObject({ monthCount: 3, weekCount: 2, todayCount: 1, circuits: 2, critical: 0, warning: 1, pending: 1, progress: 0.3 });
    expect(s.lastReadingAt).toBe('2026-11-26T05:00:00Z');
    expect(s.daily).toHaveLength(14);
    expect(s.daily[13]).toEqual({ day: '2026-11-26', count: 1 });
  });
});
