import { haversineKm } from '../domain/geo.js';
import type { FairRickshawEstimate, LatLng } from '../domain/types';

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

export function isKarachiPeakHour(nowMs = Date.now()): boolean {
  const pkt = new Date(nowMs + PKT_OFFSET_MS);
  const day = pkt.getUTCDay(); // 0 = Sun, 1..6 = Mon..Sat
  if (day === 0) return false;

  const minutes = pkt.getUTCHours() * 60 + pkt.getUTCMinutes();
  const morningPeak = minutes >= 8 * 60 && minutes <= 10 * 60 + 30;
  const eveningPeak = minutes >= 17 * 60 && minutes <= 20 * 60 + 30;
  return morningPeak || eveningPeak;
}

export async function fetchRoadDistanceKm(
  origin: LatLng,
  destination: LatLng,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<{ distanceKm: number; source: 'osrm' | 'haversine-fallback' }> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 2500;
  const fallbackKm = Number((haversineKm(origin, destination) * 1.3).toFixed(2));

  if (typeof fetchImpl !== 'function') {
    return { distanceKm: fallbackKm, source: 'haversine-fallback' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=false`;

  try {
    const res = await fetchImpl(url, { signal: controller.signal });
    if (!res.ok) {
      return { distanceKm: fallbackKm, source: 'haversine-fallback' };
    }
    const data = (await res.json()) as {
      routes?: Array<{ distance?: number }>;
    };
    const meters = data.routes?.[0]?.distance;
    if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) {
      return { distanceKm: fallbackKm, source: 'haversine-fallback' };
    }
    return { distanceKm: Number((meters / 1000).toFixed(2)), source: 'osrm' };
  } catch {
    return { distanceKm: fallbackKm, source: 'haversine-fallback' };
  } finally {
    clearTimeout(timer);
  }
}

export function calculateFairRickshaw(params: {
  distanceKm: number;
  source?: 'osrm' | 'haversine-fallback';
  nowMs?: number;
  isRaining?: boolean;
  isPeakHourOverride?: boolean;
}): FairRickshawEstimate {
  const km = Math.max(0.1, Number(params.distanceKm.toFixed(1)));
  const isPeakHour = params.isPeakHourOverride ?? isKarachiPeakHour(params.nowMs);
  const isRaining = params.isRaining ?? false;
  const multiplier = isPeakHour || isRaining ? 1.2 : 1.0;

  const lowPkr = Math.max(150, Math.round((100 + km * 35) * multiplier));
  const highPkr = Math.max(170, Math.round((100 + km * 45) * multiplier));
  const midpointPkr = Math.round((lowPkr + highPkr) / 2);

  const conditionParts: string[] = [];
  if (isRaining) conditionParts.push('Rain 1.2×');
  if (isPeakHour) conditionParts.push(isRaining ? 'Peak' : 'Peak 1.2×');
  const conditionText = conditionParts.length > 0 ? conditionParts.join(' • ') : 'Clear';

  return {
    distanceKm: km,
    source: params.source ?? 'haversine-fallback',
    isPeakHour,
    isRaining,
    multiplier,
    lowPkr,
    highPkr,
    midpointPkr,
    breakdownLine: `${km.toFixed(1)} km road • ${conditionText} • Fair range Rs. ${lowPkr}–${highPkr}`,
  };
}
