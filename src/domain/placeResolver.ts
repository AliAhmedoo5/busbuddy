import { LANDMARKS, STOPS } from './catalog';
import type { LatLng } from './types';

export interface ResolvedPlace {
  id: string;
  name: string;
  urduName: string;
  kind: 'stop' | 'landmark';
  lat: number;
  lng: number;
  nearestStopId: string;
  feederDistanceKm: number;
  aliases: string[];
}

function normalizeQuery(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ');
}

export function getAllPlaces(): ResolvedPlace[] {
  const landmarks: ResolvedPlace[] = LANDMARKS.map((lm) => ({
    id: lm.id,
    name: lm.name,
    urduName: lm.urduName,
    kind: 'landmark',
    lat: lm.lat,
    lng: lm.lng,
    nearestStopId: lm.nearestStopId,
    feederDistanceKm: lm.feederDistanceKm,
    aliases: lm.aliases,
  }));

  const stops: ResolvedPlace[] = Object.values(STOPS).map((stop) => ({
    id: stop.id,
    name: stop.name,
    urduName: stop.urduName,
    kind: 'stop',
    lat: stop.lat,
    lng: stop.lng,
    nearestStopId: stop.id,
    feederDistanceKm: 0,
    aliases: stop.aliases,
  }));

  return [...landmarks, ...stops];
}

export function resolvePlace(queryOrId: string): ResolvedPlace | null {
  if (!queryOrId.trim()) return null;
  const all = getAllPlaces();
  const byId = all.find((p) => p.id === queryOrId);
  if (byId) return byId;

  const q = normalizeQuery(queryOrId);

  // Exact match on name, Urdu name, or alias
  const exact = all.find(
    (p) =>
      normalizeQuery(p.name) === q ||
      normalizeQuery(p.urduName) === q ||
      p.aliases.some((alias) => normalizeQuery(alias) === q)
  );
  if (exact) return exact;

  // Substring match
  const partial = all.find(
    (p) =>
      normalizeQuery(p.name).includes(q) ||
      p.urduName.includes(queryOrId.trim()) ||
      p.aliases.some((alias) => {
        const normAlias = normalizeQuery(alias);
        return normAlias.includes(q) || q.includes(normAlias);
      })
  );
  return partial ?? null;
}

export function searchPlaces(query: string): ResolvedPlace[] {
  const all = getAllPlaces();
  const q = normalizeQuery(query);
  if (!q) return all;

  return all.filter(
    (p) =>
      normalizeQuery(p.name).includes(q) ||
      p.urduName.includes(query.trim()) ||
      p.aliases.some((alias) => normalizeQuery(alias).includes(q))
  );
}

export function placeCoords(place: ResolvedPlace): LatLng {
  return { lat: place.lat, lng: place.lng };
}
