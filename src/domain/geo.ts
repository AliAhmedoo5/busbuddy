import { CORRIDORS, STOPS } from './catalog.js';
import { CORRIDOR_LEG_POLYLINES } from './corridorGeometry.js';
import type { CorridorId, Direction, LatLng } from './types';

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function haversineMeters(a: LatLng, b: LatLng): number {
  return haversineKm(a, b) * 1000;
}

export function getCorridorStopIds(
  corridorId: CorridorId,
  direction: Direction
): string[] {
  const stops = CORRIDORS[corridorId].stops;
  return direction === 'outbound' ? [...stops] : [...stops].reverse();
}

export function getCorridorLegPolylines(
  corridorId: CorridorId,
  direction: Direction = 'outbound'
): LatLng[][] {
  const stops = CORRIDORS[corridorId].stops;
  const expectedLegs = Math.max(0, stops.length - 1);
  const rawLegs = CORRIDOR_LEG_POLYLINES[corridorId];

  const outboundLegs: LatLng[][] =
    Array.isArray(rawLegs) && rawLegs.length === expectedLegs
      ? rawLegs.map((leg: readonly (readonly [number, number])[]) =>
          leg.map(([lat, lng]: readonly [number, number]) => ({ lat, lng }))
        )
      : Array.from({ length: expectedLegs }, (_, idx) => [
          { lat: STOPS[stops[idx]].lat, lng: STOPS[stops[idx]].lng },
          { lat: STOPS[stops[idx + 1]].lat, lng: STOPS[stops[idx + 1]].lng },
        ]);

  if (direction === 'outbound') {
    return outboundLegs;
  }

  return outboundLegs
    .slice()
    .reverse()
    .map((leg) => leg.slice().reverse());
}

export function getCorridorPolyline(
  corridorId: CorridorId,
  direction: Direction = 'outbound'
): LatLng[] {
  const legs = getCorridorLegPolylines(corridorId, direction);
  const stitched: LatLng[] = [];

  for (const leg of legs) {
    for (let i = 0; i < leg.length; i++) {
      const pt = leg[i];
      if (i === 0 && stitched.length > 0) {
        const prev = stitched[stitched.length - 1];
        if (Math.abs(prev.lat - pt.lat) < 1e-6 && Math.abs(prev.lng - pt.lng) < 1e-6) {
          continue;
        }
      }
      stitched.push(pt);
    }
  }

  return stitched;
}

export function polylineLengthKm(points: LatLng[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineKm(points[i - 1], points[i]);
  }
  return total;
}

export interface PolylineProjection {
  point: LatLng;
  segmentIndex: number;
  t: number;
  distanceFromStartKm: number;
  distanceToLineKm: number;
}

export function interpolateAlongPolyline(
  points: LatLng[],
  distanceKm: number
): LatLng {
  if (points.length === 0) return { lat: 0, lng: 0 };
  if (points.length === 1 || distanceKm <= 0) return { ...points[0] };

  let remaining = distanceKm;
  for (let i = 1; i < points.length; i++) {
    const segLen = haversineKm(points[i - 1], points[i]);
    if (remaining <= segLen && segLen > 0) {
      const ratio = remaining / segLen;
      return {
        lat: points[i - 1].lat + (points[i].lat - points[i - 1].lat) * ratio,
        lng: points[i - 1].lng + (points[i].lng - points[i - 1].lng) * ratio,
      };
    }
    remaining -= segLen;
  }
  return { ...points[points.length - 1] };
}

export function projectOntoPolyline(
  pos: LatLng,
  points: LatLng[]
): PolylineProjection {
  if (points.length === 0) {
    return {
      point: { ...pos },
      segmentIndex: 0,
      t: 0,
      distanceFromStartKm: 0,
      distanceToLineKm: 0,
    };
  }
  if (points.length === 1) {
    return {
      point: { ...points[0] },
      segmentIndex: 0,
      t: 0,
      distanceFromStartKm: 0,
      distanceToLineKm: haversineKm(pos, points[0]),
    };
  }

  let bestDist = Infinity;
  let bestProjection: PolylineProjection = {
    point: { ...points[0] },
    segmentIndex: 0,
    t: 0,
    distanceFromStartKm: 0,
    distanceToLineKm: haversineKm(pos, points[0]),
  };

  let cumDist = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const cosLat = Math.cos(toRad((a.lat + b.lat) / 2));
    const ax = a.lng * cosLat;
    const ay = a.lat;
    const bx = b.lng * cosLat;
    const by = b.lat;
    const px = pos.lng * cosLat;
    const py = pos.lat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    const candidate: LatLng = {
      lat: a.lat + (b.lat - a.lat) * t,
      lng: a.lng + (b.lng - a.lng) * t,
    };
    const dist = haversineKm(pos, candidate);
    const segLen = haversineKm(a, b);
    if (dist < bestDist) {
      bestDist = dist;
      bestProjection = {
        point: candidate,
        segmentIndex: i,
        t,
        distanceFromStartKm: cumDist + segLen * t,
        distanceToLineKm: dist,
      };
    }
    cumDist += segLen;
  }
  return bestProjection;
}

export function stopDistanceFromStartKm(
  corridorId: CorridorId,
  direction: Direction,
  stopId: string
): number | null {
  const stopIds = getCorridorStopIds(corridorId, direction);
  const idx = stopIds.indexOf(stopId);
  if (idx === -1) return null;
  const legs = getCorridorLegPolylines(corridorId, direction);
  let dist = 0;
  for (let i = 0; i < idx; i++) {
    dist += polylineLengthKm(legs[i] ?? []);
  }
  return dist;
}

export function remainingDistanceToStopKm(
  corridorId: CorridorId,
  direction: Direction,
  busPos: LatLng,
  targetStopId: string
): number | null {
  const stopDist = stopDistanceFromStartKm(corridorId, direction, targetStopId);
  if (stopDist === null) return null;
  const polyline = getCorridorPolyline(corridorId, direction);
  const projection = projectOntoPolyline(busPos, polyline);
  const remaining = stopDist - projection.distanceFromStartKm;
  // Return null if the bus has already passed the stop beyond a 100m grace margin
  if (remaining < -0.1) return null;
  return Math.max(0, remaining);
}

export function distanceBetweenStopsOnCorridorKm(
  corridorId: CorridorId,
  fromStopId: string,
  toStopId: string
): number | null {
  const stops = CORRIDORS[corridorId].stops;
  const fromIdx = stops.indexOf(fromStopId);
  const toIdx = stops.indexOf(toStopId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return null;
  const start = Math.min(fromIdx, toIdx);
  const end = Math.max(fromIdx, toIdx);
  const outboundLegs = getCorridorLegPolylines(corridorId, 'outbound');
  let dist = 0;
  for (let i = start; i < end; i++) {
    dist += polylineLengthKm(outboundLegs[i] ?? []);
  }
  return dist;
}

export function bearingDegrees(a: LatLng, b: LatLng): number {
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function getBusBearingDegrees(bus: {
  routeId: CorridorId;
  direction: Direction;
  lat: number;
  lng: number;
}): number {
  const points = getCorridorPolyline(bus.routeId, bus.direction);
  if (points.length < 2) return 0;
  const projection = projectOntoPolyline(bus, points);
  const idx = Math.min(projection.segmentIndex, points.length - 2);
  return bearingDegrees(points[idx], points[idx + 1]);
}
