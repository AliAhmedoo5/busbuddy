import {
  buildDynamicPlace,
  resolvePlace,
  type ResolvedPlace,
} from '../domain/placeResolver';

const geocodeCache = new Map<string, ResolvedPlace | null>();

export async function geocodeKarachiPlace(
  query: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<ResolvedPlace | null> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return null;

  const localMatch = resolvePlace(trimmed);
  if (localMatch) return localMatch;

  const cacheKey = trimmed.toLowerCase();
  if (geocodeCache.has(cacheKey)) {
    return geocodeCache.get(cacheKey) ?? null;
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return null;
  }

  const timeoutMs = options.timeoutMs ?? 2500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const url =
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed + ', Karachi, Pakistan')}` +
    `&format=jsonv2&limit=1&viewbox=66.65,25.20,67.55,24.70&bounded=1`;

  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return null;
    }
    const items = (await res.json()) as Array<{
      lat?: string;
      lon?: string;
      name?: string;
      display_name?: string;
    }>;
    const hit = items?.[0];
    if (!hit) {
      geocodeCache.set(cacheKey, null);
      return null;
    }

    const lat = Number(hit.lat);
    const lng = Number(hit.lon);
    const placeName = hit.name?.trim() || trimmed;
    const resolved = buildDynamicPlace({
      name: placeName,
      lat,
      lng,
    });
    geocodeCache.set(cacheKey, resolved);
    return resolved;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function clearGeocodeCache(): void {
  geocodeCache.clear();
}
