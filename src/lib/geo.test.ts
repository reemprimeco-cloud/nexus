import { describe, expect, it } from 'vitest';
import { bearingDeg, compassPoint, haversineKm } from './geo';

const wafra = { lat: 28.5894, lng: 47.8886 };

describe('navigation maths', () => {
  it('distance: one degree of latitude ≈ 111 km', () => {
    expect(haversineKm(wafra, { lat: 29.5894, lng: 47.8886 })).toBeCloseTo(111.2, 0);
    expect(haversineKm(wafra, wafra)).toBe(0);
  });
  it('bearing: cardinal directions', () => {
    expect(bearingDeg(wafra, { lat: 28.7, lng: 47.8886 })).toBeCloseTo(0, 5);
    expect(bearingDeg(wafra, { lat: 28.5894, lng: 48.0 })).toBeCloseTo(90, 0);
    expect(bearingDeg(wafra, { lat: 28.4, lng: 47.8886 })).toBeCloseTo(180, 5);
    expect(bearingDeg(wafra, { lat: 28.5894, lng: 47.7 })).toBeCloseTo(270, 0);
  });
  it('maps a bearing to the nearest compass point', () => {
    expect(compassPoint(0)).toBe('N');
    expect(compassPoint(44)).toBe('NE');
    expect(compassPoint(200)).toBe('S');
    expect(compassPoint(350)).toBe('N');
    expect(compassPoint(-90)).toBe('W');
  });
});
