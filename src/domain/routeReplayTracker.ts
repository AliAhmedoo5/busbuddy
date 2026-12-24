import { CORRIDORS, STOPS } from './catalog';
import {
  getCorridorPolyline,
  getCorridorStopIds,
  haversineKm,
  interpolateAlongPolyline,
  polylineLengthKm,
  projectOntoPolyline,
} from './geo';
import type { CorridorId, Direction, LatLng } from './types';

export type SpeedPreset = 'cruising' | 'traffic-jam' | 'stopped';

export interface RouteReplayStep {
  lat: number;
  lng: number;
  speedKmh: number;
  direction: Direction;
  destinationLabel: string;
  nearestStopName: string;
  distanceKm: number;
  reversed: boolean;
}

export interface RouteReplayTracker {
  advance(deltaMs: number): RouteReplayStep;
  setIdentity(routeId: CorridorId, direction: Direction, initialPos?: LatLng): void;
  setSpeedPreset(preset: SpeedPreset): void;
  getSpeedPreset(): SpeedPreset;
  getState(): RouteReplayStep;
}

const SPEED_BY_PRESET: Record<SpeedPreset, number> = {
  cruising: 32,
  'traffic-jam': 8,
  stopped: 0,
};

function findNearestStopName(routeId: CorridorId, direction: Direction, pos: LatLng): string {
  const stopIds = getCorridorStopIds(routeId, direction);
  let bestName = STOPS[stopIds[0]]?.name ?? 'Terminal';
  let bestDist = Infinity;
  for (const stopId of stopIds) {
    const stop = STOPS[stopId];
    const dist = haversineKm(pos, stop);
    if (dist < bestDist) {
      bestDist = dist;
      bestName = stop.name;
    }
  }
  return bestName;
}

export function createRouteReplayTracker(options: {
  routeId: CorridorId;
  direction: Direction;
  initialPos?: LatLng;
  initialDistanceKm?: number;
  speedPreset?: SpeedPreset;
}): RouteReplayTracker {
  let routeId = options.routeId;
  let direction = options.direction;
  let speedPreset: SpeedPreset = options.speedPreset ?? 'cruising';
  let distanceKm = options.initialDistanceKm ?? 0;

  if (options.initialPos) {
    const proj = projectOntoPolyline(
      options.initialPos,
      getCorridorPolyline(routeId, direction)
    );
    distanceKm = proj.distanceFromStartKm;
  }

  const buildSnapshot = (reversed: boolean): RouteReplayStep => {
    const corridor = CORRIDORS[routeId];
    const polyline = getCorridorPolyline(routeId, direction);
    const pos = interpolateAlongPolyline(polyline, distanceKm);
    return {
      lat: Number(pos.lat.toFixed(6)),
      lng: Number(pos.lng.toFixed(6)),
      speedKmh: SPEED_BY_PRESET[speedPreset],
      direction,
      destinationLabel:
        direction === 'outbound'
          ? corridor.outboundTerminal
          : corridor.inboundTerminal,
      nearestStopName: findNearestStopName(routeId, direction, pos),
      distanceKm,
      reversed,
    };
  };

  return {
    advance(deltaMs: number): RouteReplayStep {
      const speedKmh = SPEED_BY_PRESET[speedPreset];
      const deltaHours = Math.max(0, deltaMs) / 3_600_000;
      const polyline = getCorridorPolyline(routeId, direction);
      const totalLen = polylineLengthKm(polyline);
      let nextDist = distanceKm + speedKmh * deltaHours;
      let reversed = false;

      if (nextDist >= totalLen && totalLen > 0) {
        direction = direction === 'outbound' ? 'inbound' : 'outbound';
        nextDist = 0;
        reversed = true;
      }

      distanceKm = Math.max(0, nextDist);
      return buildSnapshot(reversed);
    },

    setIdentity(nextRouteId: CorridorId, nextDirection: Direction, initialPos?: LatLng) {
      routeId = nextRouteId;
      direction = nextDirection;
      if (initialPos) {
        const proj = projectOntoPolyline(
          initialPos,
          getCorridorPolyline(routeId, direction)
        );
        distanceKm = proj.distanceFromStartKm;
      } else {
        distanceKm = 0;
      }
    },

    setSpeedPreset(preset: SpeedPreset) {
      speedPreset = preset;
    },

    getSpeedPreset() {
      return speedPreset;
    },

    getState() {
      return buildSnapshot(false);
    },
  };
}
