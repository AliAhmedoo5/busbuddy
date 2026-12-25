import { getCorridorPolyline, haversineKm, projectOntoPolyline } from './geo';
import type { CorridorId, Direction, GpsSource, LatLng } from './types';

export const INDOOR_CORRIDOR_THRESHOLD_KM = 2.0;
export const STATIONARY_SPEED_KMH = 1.5;
export const MAX_VALID_SPEED_KMH = 150;

export interface GpsReading {
  lat: number;
  lng: number;
  speedMs: number | null;
  timestampMs: number;
}

export interface GpsGuardResult {
  lat: number;
  lng: number;
  speedKmh: number;
  isAtRest: boolean;
  speedLabel: string;
  gpsSource: GpsSource;
  isIndoorSafeguardActive: boolean;
  badgeLabel: string;
  distanceFromCorridorKm: number;
}

export function evaluateGpsReading(
  reading: GpsReading,
  prevReading: GpsReading | null,
  corridorId: CorridorId,
  direction: Direction,
  lastPinnedPos: LatLng
): GpsGuardResult {
  let rawSpeedKmh = 0;
  if (reading.speedMs !== null && Number.isFinite(reading.speedMs) && reading.speedMs >= 0) {
    rawSpeedKmh = reading.speedMs * 3.6;
  } else if (prevReading && reading.timestampMs > prevReading.timestampMs) {
    const dtHours = (reading.timestampMs - prevReading.timestampMs) / 3_600_000;
    const distKm = haversineKm(prevReading, reading);
    rawSpeedKmh = dtHours > 0 ? distKm / dtHours : 0;
  }

  const isAtRest = rawSpeedKmh < STATIONARY_SPEED_KMH;
  const speedKmh = isAtRest
    ? 0
    : Math.min(MAX_VALID_SPEED_KMH, Math.max(0, Math.round(rawSpeedKmh)));
  const speedLabel = isAtRest ? '0 km/h (At Rest)' : `${speedKmh} km/h`;

  const polyline = getCorridorPolyline(corridorId, direction);
  const projection = projectOntoPolyline(reading, polyline);
  const isIndoorSafeguardActive =
    projection.distanceToLineKm > INDOOR_CORRIDOR_THRESHOLD_KM;

  if (isIndoorSafeguardActive) {
    return {
      lat: lastPinnedPos.lat,
      lng: lastPinnedPos.lng,
      speedKmh,
      isAtRest,
      speedLabel,
      gpsSource: 'indoor-speed-only',
      isIndoorSafeguardActive: true,
      badgeLabel: 'GPS Speed Only (Indoor)',
      distanceFromCorridorKm: projection.distanceToLineKm,
    };
  }

  return {
    lat: reading.lat,
    lng: reading.lng,
    speedKmh,
    isAtRest,
    speedLabel,
    gpsSource: 'real-gps',
    isIndoorSafeguardActive: false,
    badgeLabel: 'Real GPS',
    distanceFromCorridorKm: projection.distanceToLineKm,
  };
}
