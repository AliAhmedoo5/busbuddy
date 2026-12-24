import { describe, expect, it, vi } from 'vitest';
import { LANDMARKS } from '../catalog';
import { classifyCrowdTier } from '../crowdTier';
import { calculateBusLegFarePkr, calculateFeederLeg } from '../fares';
import { resolvePlace } from '../placeResolver';
import { planTrip, TRANSFER_TIME_MIN } from '../routing';
import { computeVerdict } from '../verdict';
import {
  calculateFairRickshaw,
  fetchRoadDistanceKm,
  isKarachiPeakHour,
} from '../../services/rickshaw';
import { createLocalTelemetryStore } from '../../store/telemetryStore';

describe('Place resolver, slab fares, and Feeder Legs', () => {
  it('resolves curated landmarks by English, Roman Urdu, and Urdu script', () => {
    expect(LANDMARKS).toHaveLength(10);
    expect(resolvePlace('Naya Nazimabad')?.id).toBe('naya-nazimabad');
    expect(resolvePlace('نیا ناظم آباد')?.id).toBe('naya-nazimabad');
    expect(resolvePlace('زیتون اشرف آئی ٹی پارک')?.id).toBe('zaitoon-ashraf-it-park');
    expect(resolvePlace('جامعہ کراچی')?.id).toBe('karachi-university');
    expect(resolvePlace('ڈولمین مال کلفٹن')?.id).toBe('dolmen-mall-clifton');
  });

  it('classifies Feeder Legs as walk <= 0.8 km and rickshaw > 0.8 km', () => {
    const walk = calculateFeederLeg({
      kind: 'destination',
      placeName: 'Zaitoon Ashraf IT Park',
      stopId: 'baloch-colony',
      stopName: 'Baloch Colony',
      distanceKm: 0.3,
    });
    expect(walk.mode).toBe('walk');
    expect(walk.farePkr).toBe(0);

    const rickshaw = calculateFeederLeg({
      kind: 'origin',
      placeName: 'Naya Nazimabad',
      stopId: 'sakhi-hasan',
      stopName: 'Sakhi Hasan',
      distanceKm: 3.5,
    });
    expect(rickshaw.mode).toBe('rickshaw');
    expect(rickshaw.farePkr).toBeGreaterThan(0);
  });

  it('enforces official 2025/2026 PBS and Green Line BRT slab fares', () => {
    expect(calculateBusLegFarePkr('pbs', 10)).toBe(80);
    expect(calculateBusLegFarePkr('pbs', 15)).toBe(80);
    expect(calculateBusLegFarePkr('pbs', 15.1)).toBe(120);

    expect(calculateBusLegFarePkr('green-line', 3.5)).toBe(15);
    expect(calculateBusLegFarePkr('green-line', 6)).toBe(25);
    expect(calculateBusLegFarePkr('green-line', 10)).toBe(35);
    expect(calculateBusLegFarePkr('green-line', 14)).toBe(45);
    expect(calculateBusLegFarePkr('green-line', 18)).toBe(55);
  });
});

describe('BFS Trip Planner, Fair Rickshaw & Verdict engine', () => {
  it('plans Naya Nazimabad -> Zaitoon Ashraf IT Park with Feeder Legs and 4-min transfer', () => {
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const options = planTrip(
      'naya-nazimabad',
      'zaitoon-ashraf-it-park',
      store.getBuses()
    );
    expect(options.length).toBeGreaterThan(0);

    const best = options[0];
    expect(best.originFeeder?.mode).toBe('rickshaw');
    expect(best.originFeeder?.distanceKm).toBe(3.5);
    expect(best.destinationFeeder?.mode).toBe('walk');
    expect(best.destinationFeeder?.distanceKm).toBe(0.3);
    expect(best.transferTimeMin).toBe(TRANSFER_TIME_MIN);
    expect(best.legs.length).toBe(2);
    expect(best.legs[0].routeId).toBe('GL');
    expect(best.legs[1].routeId).toBe('R2');
    store.dispose();
  });

  it('uses worst-leg Crowd Tier across multi-leg trips (never averaged)', () => {
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const gl = store.getBus('GL-02')!;
    const r2 = store.getBus('R2-04')!;
    store.publishBus({ ...gl, occupancy: 10 }); // Seats Free
    store.publishBus({ ...r2, occupancy: 76 }); // Packed / Overloaded

    const options = planTrip(
      'naya-nazimabad',
      'zaitoon-ashraf-it-park',
      store.getBuses()
    );
    expect(options[0].worstCrowdTier.id).toBe('packed-overloaded');
    store.dispose();
  });

  it('detects Karachi PKT peak hours (Mon-Sat 08:00-10:30 & 17:00-20:30)', () => {
    // Mon 09:00 PKT = Mon 04:00 UTC
    const monMorning = Date.UTC(2026, 11, 28, 4, 0, 0);
    // Sun 09:00 PKT = Sun 04:00 UTC (off-peak)
    const sunMorning = Date.UTC(2026, 11, 27, 4, 0, 0);
    // Mon 13:00 PKT = Mon 08:00 UTC (off-peak)
    const monMidday = Date.UTC(2026, 11, 28, 8, 0, 0);

    expect(isKarachiPeakHour(monMorning)).toBe(true);
    expect(isKarachiPeakHour(sunMorning)).toBe(false);
    expect(isKarachiPeakHour(monMidday)).toBe(false);
  });

  it('falls back to Haversine x 1.3 when OSRM fails or times out and applies clamping', async () => {
    const failFetch = vi.fn(async () => {
      throw new Error('OSRM timeout');
    });
    const res = await fetchRoadDistanceKm(
      { lat: 24.9564, lng: 67.0241 },
      { lat: 24.8617, lng: 67.0736 },
      { fetchImpl: failFetch }
    );
    expect(res.source).toBe('haversine-fallback');
    expect(res.distanceKm).toBeGreaterThan(10);

    const short = calculateFairRickshaw({
      distanceKm: 0.5,
      isPeakHourOverride: false,
      isRaining: false,
    });
    expect(short.lowPkr).toBe(150);
    expect(short.highPkr).toBe(170);

    const peak = calculateFairRickshaw({
      distanceKm: 10,
      isPeakHourOverride: true,
      isRaining: false,
    });
    expect(peak.lowPkr).toBe(Math.round((100 + 350) * 1.2));
    expect(peak.highPkr).toBe(Math.round((100 + 450) * 1.2));
    expect(peak.breakdownLine).toContain('Peak 1.2×');
  });

  it('computes WAIT, BORDERLINE, and SWITCH Verdicts from wait and Crowd Tier', () => {
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const baseTrip = planTrip('naya-nazimabad', 'zaitoon-ashraf-it-park', store.getBuses())[0];
    const rickshaw = calculateFairRickshaw({
      distanceKm: 12,
      isPeakHourOverride: false,
      isRaining: false,
    });

    const waitVerdict = computeVerdict(
      { ...baseTrip, totalWaitMin: 10, worstCrowdTier: classifyCrowdTier(40, 'pbs') },
      rickshaw
    );
    expect(waitVerdict.type).toBe('WAIT');
    expect(waitVerdict.headline).toMatch(/Save Rs\./);

    const borderline = computeVerdict(
      { ...baseTrip, totalWaitMin: 18, worstCrowdTier: classifyCrowdTier(40, 'pbs') },
      rickshaw
    );
    expect(borderline.type).toBe('BORDERLINE');

    const switchPacked = computeVerdict(
      { ...baseTrip, totalWaitMin: 5, worstCrowdTier: classifyCrowdTier(78, 'pbs') },
      rickshaw
    );
    expect(switchPacked.type).toBe('SWITCH');

    const switchSlow = computeVerdict(
      { ...baseTrip, totalWaitMin: 24, worstCrowdTier: classifyCrowdTier(20, 'pbs') },
      rickshaw
    );
    expect(switchSlow.type).toBe('SWITCH');
    store.dispose();
  });
});
