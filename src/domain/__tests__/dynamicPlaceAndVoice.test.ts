import { describe, expect, it, vi } from 'vitest';
import {
  buildDynamicPlace,
  findNearestStop,
  resolvePlace,
} from '../placeResolver';
import {
  countWords,
  extractActionDeterministically,
  MAX_TELEGRAPH_WORDS,
} from '../assistantEngine';
import { STOPS } from '../catalog';
import { planTrip } from '../routing';
import { clearGeocodeCache, geocodeKarachiPlace } from '../../services/geocoder';
import { handleChatRequest } from '../../server/chatHandler';
import { createInitialFleetPackets } from '../../store/fleetReplay';

const FIXED_NOW = Date.UTC(2026, 11, 25, 4, 0, 0);

describe('Dynamic nearest-stop resolution & geocoding', () => {
  it('computes nearest corridor stop dynamically for arbitrary Karachi coordinates', () => {
    const nearAgaKhan = findNearestStop({ lat: 24.8919, lng: 67.0747 });
    expect(nearAgaKhan.stop.id).toBeDefined();
    expect(STOPS[nearAgaKhan.stop.id]).toBeDefined();
    expect(nearAgaKhan.feederDistanceKm).toBeGreaterThan(0);

    const outOfKarachi = buildDynamicPlace({
      name: 'Lahore Liberty Market',
      lat: 31.5102,
      lng: 74.3441,
    });
    expect(outOfKarachi).toBeNull();
  });

  it('resolves off-catalog Karachi areas via KARACHI_DYNAMIC_AREAS with dynamic nearest stops', () => {
    const places = ['Tariq Road', 'LuckyOne Mall', 'Aga Khan Hospital', 'DHA Phase 6'];
    for (const name of places) {
      const resolved = resolvePlace(name);
      expect(resolved, `${name} should resolve`).not.toBeNull();
      expect(STOPS[resolved!.nearestStopId]).toBeDefined();
      expect(resolved!.feederDistanceKm).toBeGreaterThanOrEqual(0);
    }
  });

  it('geocodes arbitrary Karachi places via Nominatim fallback and caches result', async () => {
    clearGeocodeCache();
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify([
          { lat: '24.8995', lon: '67.0725', name: 'Unique Karachi Cafe' },
        ]),
        { status: 200 }
      )
    );
    const first = await geocodeKarachiPlace('Unique Karachi Cafe', {
      fetchImpl: fetchMock,
    });
    expect(first).not.toBeNull();
    expect(first!.nearestStopId).toBe('civic-centre');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await geocodeKarachiPlace('Unique Karachi Cafe', {
      fetchImpl: fetchMock,
    });
    expect(second?.id).toBe(first?.id);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('plans trips directly between two dynamic ResolvedPlace objects', () => {
    const origin = resolvePlace('Tariq Road')!;
    const dest = resolvePlace('LuckyOne Mall')!;
    const options = planTrip(origin, dest, createInitialFleetPackets(FIXED_NOW), {
      nowMs: FIXED_NOW,
    });
    expect(options.length).toBeGreaterThan(0);
    expect(options[0].originFeeder).not.toBeNull();
    expect(options[0].destinationFeeder).not.toBeNull();
  });

  it('resolves dynamic areas in deterministic voice fallback without Gemini', () => {
    const action = extractActionDeterministically(
      'Tariq Road se LuckyOne Mall jana hai'
    );
    expect(action.mode).toBe('plan');
    expect(action.originPlace?.name).toBe('Tariq Road');
    expect(action.destinationPlace?.name).toBe('LuckyOne Mall');
    expect(action.originNearestStopId).toBeDefined();
    expect(action.destinationNearestStopId).toBeDefined();
  });

  it('resolves Gemini originPlace/destinationPlace coordinates to nearest stops in /api/chat', async () => {
    const buses = createInitialFleetPackets(FIXED_NOW);
    const generateContent = vi.fn(async () => ({
      text: JSON.stringify({
        action: {
          mode: 'plan',
          originPlace: { name: 'Custom Bakery', lat: 24.871, lng: 67.06 },
          destinationPlace: { name: 'Custom Tech Office', lat: 24.931, lng: 67.108 },
        },
        language: 'en',
      }),
    }));

    const result = await handleChatRequest(
      {
        text: 'From Custom Bakery to Custom Tech Office',
        buses,
        nowMs: FIXED_NOW,
      },
      { genAiClient: { models: { generateContent } }, apiKey: 'test-key' }
    );

    expect(result.source).toBe('gemini');
    expect(result.action.mode).toBe('plan');
    expect(result.action.originPlace?.nearestStopId).toBeDefined();
    expect(result.action.destinationPlace?.nearestStopId).toBeDefined();
    expect(countWords(result.reply)).toBeLessThanOrEqual(MAX_TELEGRAPH_WORDS);
    expect(result.reply).toContain('Via ');
  });
});
