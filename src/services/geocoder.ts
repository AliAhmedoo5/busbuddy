import {
  buildDynamicPlace,
  resolvePlace,
  type ResolvedPlace,
} from '../domain/placeResolver';

const geocodeCache = new Map<string, ResolvedPlace | null>();
const geocodeSearchCache = new Map<string, ResolvedPlace[]>();

export async function searchKarachiPlaces(
  query: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number; limit?: number } = {}
): Promise<ResolvedPlace[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  const limit = options.limit ?? 5;
  const cacheKey = `${trimmed.toLowerCase()}::${limit}`;
  if (geocodeSearchCache.has(cacheKey)) {
    return geocodeSearchCache.get(cacheKey) ?? [];
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return [];
  }

  const timeoutMs = options.timeoutMs ?? 2500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const url =
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed + ', Karachi, Pakistan')}` +
    `&format=jsonv2&limit=${limit}&viewbox=66.65,25.20,67.55,24.70&bounded=1`;

  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return [];
    }
    const items = (await res.json()) as Array<{
      lat?: string;
      lon?: string;
      name?: string;
      display_name?: string;
    }>;
    if (!Array.isArray(items) || items.length === 0) {
      geocodeSearchCache.set(cacheKey, []);
      return [];
    }

    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const results: ResolvedPlace[] = [];

    for (const hit of items) {
      const lat = Number(hit.lat);
      const lng = Number(hit.lon);
      const placeName = hit.name?.trim() || hit.display_name?.split(',')[0]?.trim() || trimmed;
      const resolved = buildDynamicPlace({
        name: placeName,
        lat,
        lng,
      });
      if (!resolved) continue;
      const normName = resolved.name.toLowerCase();
      if (seenIds.has(resolved.id) || seenNames.has(normName)) continue;
      seenIds.add(resolved.id);
      seenNames.add(normName);
      results.push(resolved);
    }

    geocodeSearchCache.set(cacheKey, results);
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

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

  const hits = await searchKarachiPlaces(trimmed, {
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    limit: 1,
  });
  const resolved = hits[0] ?? null;
  geocodeCache.set(cacheKey, resolved);
  return resolved;
}

export function clearGeocodeCache(): void {
  geocodeCache.clear();
  geocodeSearchCache.clear();
}
