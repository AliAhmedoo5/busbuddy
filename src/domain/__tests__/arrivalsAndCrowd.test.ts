import { describe, expect, it, vi } from 'vitest';
import { STOPS } from '../catalog';
import { classifyCrowdTier, worstCrowdTier } from '../crowdTier';
import {
  computeEtaSeconds,
  detectAtStop,
  evaluateIndoorGps,
  formatLedEta,
  getArrivalsForStop,
  getFreshnessInfo,
} from '../arrivals';
import { computeRainBufferMin, fetchKarachiWeather } from '../../services/weather';
import { createLocalTelemetryStore } from '../../store/telemetryStore';

describe('Seat-anchored Crowd Tier classification', () => {
  it('enforces exact PBS boundaries (31 seated / 49 standing / 80 max)', () => {
    expect(classifyCrowdTier(0, 'pbs').id).toBe('seats-free');
    expect(classifyCrowdTier(27, 'pbs').id).toBe('seats-free');
    expect(classifyCrowdTier(28, 'pbs').id).toBe('standing-room');
    expect(classifyCrowdTier(53, 'pbs').id).toBe('standing-room');
    expect(classifyCrowdTier(54, 'pbs').id).toBe('crowded');
    expect(classifyCrowdTier(68, 'pbs').id).toBe('crowded');
    expect(classifyCrowdTier(69, 'pbs').id).toBe('packed-overloaded');
    expect(classifyCrowdTier(80, 'pbs').isOverloaded).toBe(false);
    expect(classifyCrowdTier(92, 'pbs').displayLabel).toBe('Overloaded (+12)');
  });

  it('enforces exact Green Line boundaries (40 seated / 110 standing / 150 max)', () => {
    expect(classifyCrowdTier(36, 'green-line').id).toBe('seats-free');
    expect(classifyCrowdTier(37, 'green-line').id).toBe('standing-room');
    expect(classifyCrowdTier(89, 'green-line').id).toBe('standing-room');
    expect(classifyCrowdTier(90, 'green-line').id).toBe('crowded');
    expect(classifyCrowdTier(127, 'green-line').id).toBe('crowded');
    expect(classifyCrowdTier(128, 'green-line').id).toBe('packed-overloaded');
    expect(classifyCrowdTier(165, 'green-line').displayLabel).toBe('Overloaded (+15)');
  });

  it('selects the worst Crowd Tier without averaging', () => {
    const worst = worstCrowdTier([
      classifyCrowdTier(10, 'pbs'),
      classifyCrowdTier(75, 'pbs'),
    ]);
    expect(worst.id).toBe('packed-overloaded');
  });
});

describe('Geofenced ETAs, rain buffers, indoor GPS safeguard & freshness', () => {
  it('reports At Stop only when distance < 100m and speed < 5 km/h', () => {
    const bc = STOPS['baloch-colony'];
    expect(
      detectAtStop({ routeId: 'R2', lat: bc.lat, lng: bc.lng, speedKmh: 2 })
    )?.toMatchObject({ stopId: 'baloch-colony', label: 'At Stop: Baloch Colony' });

    expect(
      detectAtStop({ routeId: 'R2', lat: bc.lat, lng: bc.lng, speedKmh: 12 })
    ).toBeNull();
  });

  it('computes rain buffers and Open-Meteo fallback cleanly', async () => {
    expect(computeRainBufferMin(0)).toBe(0);
    expect(computeRainBufferMin(0.5)).toBe(3);
    expect(computeRainBufferMin(2.0)).toBe(3);
    expect(computeRainBufferMin(2.1)).toBe(6);

    const okFetch = vi.fn(async () =>
      new Response(JSON.stringify({ current: { temperature_2m: 26, precipitation: 1.2 } }), {
        status: 200,
      })
    );
    const rainy = await fetchKarachiWeather({ fetchImpl: okFetch });
    expect(rainy.rainBufferMin).toBe(3);
    expect(rainy.isFallback).toBe(false);

    const failFetch = vi.fn(async () => {
      throw new Error('network down');
    });
    const fallback = await fetchKarachiWeather({ fetchImpl: failFetch });
    expect(fallback.rainBufferMin).toBe(0);
    expect(fallback.isFallback).toBe(true);
  });

  it('uses effectiveSpeedKmh = max(speedKmh, 15) and formats Amber LED urgency', () => {
    // 1.5 km at 0 km/h uses 15 km/h => 6 min (360s)
    expect(computeEtaSeconds(1.5, 0, 0)).toBe(360);
    // +3 min rain buffer => 540s
    expect(computeEtaSeconds(1.5, 0, 3)).toBe(540);

    expect(formatLedEta(300, false)).toBe('05 MIN');
    expect(formatLedEta(45, false)).toBe('IN 45S');
    expect(formatLedEta(0, true)).toBe('AT STOP');
  });

  it('pins off-corridor (> 2 km) GPS coordinates with GPS Speed Only (Indoor)', () => {
    const lastPos = STOPS['baloch-colony'];
    const farPoint = { lat: 24.98, lng: 67.35 };
    const result = evaluateIndoorGps(farPoint, 'R2', lastPos);
    expect(result.isIndoorSpeedOnly).toBe(true);
    expect(result.label).toBe('GPS Speed Only (Indoor)');
    expect(result.position).toEqual(lastPos);
  });

  it('classifies Live Verified, Simulated Live, and Scheduled Est. freshness', () => {
    const now = 1_735_065_600_000;
    expect(getFreshnessInfo('live-sensor', now - 10_000, now).label).toBe(
      'Live Verified (10s ago)'
    );
    expect(getFreshnessInfo('live-sensor', now - 45_000, now).label).toBe(
      'Scheduled Est.'
    );
    expect(getFreshnessInfo('demo-replay', now - 3_000, now).label).toBe(
      'Simulated Live'
    );
    expect(getFreshnessInfo('scheduled', now, now).label).toBe('Scheduled Est.');
  });

  it('returns live approaching buses plus Scheduled Est. for unsimulated corridors at Baloch Colony', () => {
    const now = 1_735_065_600_000;
    const store = createLocalTelemetryStore({ createChannel: () => null, nowMs: now });
    const arrivals = getArrivalsForStop('baloch-colony', store.getBuses(), { nowMs: now });
    const routeIds = arrivals.map((a) => a.routeId);
    expect(routeIds).toContain('R1');
    expect(routeIds).toContain('R2');
    expect(routeIds).toContain('R9');
    expect(arrivals.find((a) => a.routeId === 'R9')?.freshness.label).toBe('Scheduled Est.');
    store.dispose();
  });
});
