import { describe, expect, it } from 'vitest';
import { STOPS } from '../catalog';
import { evaluateGpsReading } from '../gpsSpeedGuard';

describe('Real Device GPS Speed & Indoor Safeguard', () => {
  const baloch = STOPS['baloch-colony'];

  it('uses coords.speed * 3.6 when speed is provided and sets real-gps when on corridor', () => {
    const result = evaluateGpsReading(
      { lat: baloch.lat, lng: baloch.lng, speedMs: 10, timestampMs: 10_000 },
      null,
      'R2',
      'outbound',
      { lat: baloch.lat, lng: baloch.lng }
    );

    expect(result.speedKmh).toBe(36);
    expect(result.isAtRest).toBe(false);
    expect(result.speedLabel).toBe('36 km/h');
    expect(result.gpsSource).toBe('real-gps');
    expect(result.isIndoorSafeguardActive).toBe(false);
    expect(result.lat).toBeCloseTo(baloch.lat, 5);
    expect(result.lng).toBeCloseTo(baloch.lng, 5);
  });

  it('falls back to Haversine distance / dt when coords.speed is null', () => {
    const prev = { lat: baloch.lat, lng: baloch.lng, speedMs: null, timestampMs: 0 };
    // ~0.009 deg latitude ~= 1.0 km; over 120s (1/30 hr) ~= 30 km/h
    const curr = {
      lat: baloch.lat + 0.009,
      lng: baloch.lng,
      speedMs: null,
      timestampMs: 120_000,
    };

    const result = evaluateGpsReading(curr, prev, 'R2', 'outbound', {
      lat: baloch.lat,
      lng: baloch.lng,
    });

    expect(result.speedKmh).toBeGreaterThanOrEqual(28);
    expect(result.speedKmh).toBeLessThanOrEqual(32);
    expect(result.isAtRest).toBe(false);
  });

  it('displays 0 km/h (At Rest) when stationary (< 1.5 km/h)', () => {
    const result = evaluateGpsReading(
      { lat: baloch.lat, lng: baloch.lng, speedMs: 0.2, timestampMs: 5_000 },
      null,
      'R2',
      'outbound',
      { lat: baloch.lat, lng: baloch.lng }
    );

    expect(result.speedKmh).toBe(0);
    expect(result.isAtRest).toBe(true);
    expect(result.speedLabel).toBe('0 km/h (At Rest)');
  });

  it('pins marker to last polyline position and labels GPS Speed Only (Indoor) when > 2 km off-corridor', () => {
    const lastPinned = { lat: baloch.lat, lng: baloch.lng };
    // Far off R2 corridor (~12 km west over Arabian Sea)
    const farIndoor = {
      lat: 24.81,
      lng: 66.92,
      speedMs: 6, // 21.6 -> 22 km/h
      timestampMs: 15_000,
    };

    const result = evaluateGpsReading(farIndoor, null, 'R2', 'outbound', lastPinned);

    expect(result.isIndoorSafeguardActive).toBe(true);
    expect(result.gpsSource).toBe('indoor-speed-only');
    expect(result.badgeLabel).toBe('GPS Speed Only (Indoor)');
    expect(result.lat).toBe(lastPinned.lat);
    expect(result.lng).toBe(lastPinned.lng);
    expect(result.speedKmh).toBe(22);
    expect(result.distanceFromCorridorKm).toBeGreaterThan(2);
  });

  it('clamps extreme mobile GPS jumps to 150 km/h to satisfy Firestore security rules', () => {
    const result = evaluateGpsReading(
      { lat: baloch.lat, lng: baloch.lng, speedMs: 80, timestampMs: 20_000 },
      null,
      'R2',
      'outbound',
      { lat: baloch.lat, lng: baloch.lng }
    );

    expect(result.speedKmh).toBe(150);
    expect(result.speedLabel).toBe('150 km/h');
    expect(result.isAtRest).toBe(false);
  });
});
