import { CORRIDORS, FLEET_SPECS } from '../domain/catalog.js';
import {
  getCorridorPolyline,
  interpolateAlongPolyline,
  polylineLengthKm,
  projectOntoPolyline,
  stopDistanceFromStartKm,
} from '../domain/geo.js';
import type { CorridorId, Direction, TelemetryPacket, TelemetryStore } from '../domain/types';

export interface ReplaySeed {
  busId: string;
  routeId: CorridorId;
  direction: Direction;
  nearStopId: string;
  offsetBeforeStopKm: number;
  speedKmh: number;
  occupancy: number;
  boardedCount: number;
  alightedCount: number;
}

export const INITIAL_REPLAY_SEEDS: ReplaySeed[] = [
  {
    busId: 'GL-02',
    routeId: 'GL',
    direction: 'outbound',
    nearStopId: 'sakhi-hasan',
    offsetBeforeStopKm: 1.2,
    speedKmh: 36,
    occupancy: 48,
    boardedCount: 54,
    alightedCount: 6,
  },
  {
    busId: 'R1-07',
    routeId: 'R1',
    direction: 'outbound',
    nearStopId: 'baloch-colony',
    offsetBeforeStopKm: 2.0,
    speedKmh: 28,
    occupancy: 22,
    boardedCount: 30,
    alightedCount: 8,
  },
  {
    busId: 'R2-04',
    routeId: 'R2',
    direction: 'outbound',
    nearStopId: 'numaish',
    offsetBeforeStopKm: 1.8,
    speedKmh: 34,
    occupancy: 52,
    boardedCount: 61,
    alightedCount: 9,
  },
  {
    busId: 'R3-03',
    routeId: 'R3',
    direction: 'outbound',
    nearStopId: 'university-rd',
    offsetBeforeStopKm: 1.4,
    speedKmh: 26,
    occupancy: 61,
    boardedCount: 70,
    alightedCount: 9,
  },
];

export function createInitialFleetPackets(nowMs = Date.now()): TelemetryPacket[] {
  return INITIAL_REPLAY_SEEDS.map((seed) => {
    const corridor = CORRIDORS[seed.routeId];
    const spec = FLEET_SPECS[corridor.fleetType];
    const polyline = getCorridorPolyline(seed.routeId, seed.direction);
    const stopDist = stopDistanceFromStartKm(seed.routeId, seed.direction, seed.nearStopId) ?? 0;
    const dist = Math.max(0, stopDist - seed.offsetBeforeStopKm);
    const pos = interpolateAlongPolyline(polyline, dist);

    return {
      busId: seed.busId,
      routeId: seed.routeId,
      routeName: corridor.name,
      fleetType: corridor.fleetType,
      direction: seed.direction,
      destinationLabel:
        seed.direction === 'outbound'
          ? corridor.outboundTerminal
          : corridor.inboundTerminal,
      lat: Number(pos.lat.toFixed(6)),
      lng: Number(pos.lng.toFixed(6)),
      speedKmh: seed.speedKmh,
      gpsSource: 'route-replay',
      boardedCount: seed.boardedCount,
      alightedCount: seed.alightedCount,
      occupancy: seed.occupancy,
      seatedCapacity: spec.seatedCapacity,
      maxCapacity: spec.maxCapacity,
      countingMode: 'doorway',
      fps: 15,
      source: 'demo-replay',
      timestamp: nowMs,
    };
  });
}

export interface FleetReplayEngine {
  start(): void;
  stop(): void;
  tick(deltaMs: number, nowMs?: number): void;
  reset(nowMs?: number): void;
}

interface ReplayBusState {
  busId: string;
  routeId: CorridorId;
  direction: Direction;
  distanceKm: number;
  baseSpeedKmh: number;
  occupancy: number;
  boardedCount: number;
  alightedCount: number;
}

function buildInitialStates(): Map<string, ReplayBusState> {
  const map = new Map<string, ReplayBusState>();
  for (const seed of INITIAL_REPLAY_SEEDS) {
    const stopDist =
      stopDistanceFromStartKm(seed.routeId, seed.direction, seed.nearStopId) ?? 0;
    map.set(seed.busId, {
      busId: seed.busId,
      routeId: seed.routeId,
      direction: seed.direction,
      distanceKm: Math.max(0, stopDist - seed.offsetBeforeStopKm),
      baseSpeedKmh: seed.speedKmh,
      occupancy: seed.occupancy,
      boardedCount: seed.boardedCount,
      alightedCount: seed.alightedCount,
    });
  }
  return map;
}

export function createFleetReplayEngine(
  store: TelemetryStore,
  options: { tickMs?: number } = {}
): FleetReplayEngine {
  const tickMs = options.tickMs ?? 3000;
  let timer: ReturnType<typeof setInterval> | null = null;
  let states = buildInitialStates();

  const seedStore = (nowMs = Date.now()) => {
    for (const packet of createInitialFleetPackets(nowMs)) {
      const existing = store.getBus(packet.busId);
      if (!existing || existing.source !== 'live-sensor') {
        store.publishBus(packet);
      }
    }
  };

  const tick = (deltaMs: number, nowMs = Date.now()) => {
    const deltaHours = Math.max(0, deltaMs) / 3_600_000;

    for (const state of states.values()) {
      const existing = store.getBus(state.busId);
      if (existing && existing.source === 'live-sensor' && nowMs - existing.timestamp <= 30_000) {
        continue;
      }

      const corridor = CORRIDORS[state.routeId];
      const spec = FLEET_SPECS[corridor.fleetType];
      const polyline = getCorridorPolyline(state.routeId, state.direction);
      const totalLen = polylineLengthKm(polyline);

      const wave = Math.sin(nowMs / 15_000 + state.distanceKm);
      const speedKmh = Math.max(12, Math.round(state.baseSpeedKmh + wave * 6));
      let nextDist = state.distanceKm + speedKmh * deltaHours;

      // Terminal direction reversal & automatic occupancy drift reset
      if (nextDist >= totalLen) {
        state.direction = state.direction === 'outbound' ? 'inbound' : 'outbound';
        nextDist = 0;
        state.boardedCount = 0;
        state.alightedCount = 0;
        state.occupancy = Math.round(spec.seatedCapacity * 0.35);
      }
      state.distanceKm = nextDist;

      const activePolyline = getCorridorPolyline(state.routeId, state.direction);
      const pos = interpolateAlongPolyline(activePolyline, state.distanceKm);

      store.publishBus({
        busId: state.busId,
        routeId: state.routeId,
        routeName: corridor.name,
        fleetType: corridor.fleetType,
        direction: state.direction,
        destinationLabel:
          state.direction === 'outbound'
            ? corridor.outboundTerminal
            : corridor.inboundTerminal,
        lat: Number(pos.lat.toFixed(6)),
        lng: Number(pos.lng.toFixed(6)),
        speedKmh,
        gpsSource: 'route-replay',
        boardedCount: state.boardedCount,
        alightedCount: state.alightedCount,
        occupancy: state.occupancy,
        seatedCapacity: spec.seatedCapacity,
        maxCapacity: spec.maxCapacity,
        countingMode: 'doorway',
        fps: 15,
        source: 'demo-replay',
        timestamp: nowMs,
      });
    }

    // Advance dispatched *-RELIEF buses gently so they stay fresh and glide along their corridor
    for (const bus of store.getBuses()) {
      if (!bus.busId.endsWith('-RELIEF') || bus.source !== 'demo-replay') continue;
      const corridor = CORRIDORS[bus.routeId];
      let direction: Direction = bus.direction;
      let polyline = getCorridorPolyline(bus.routeId, direction);
      const totalLen = polylineLengthKm(polyline);
      const proj = projectOntoPolyline(bus, polyline);
      const speedKmh = Math.max(20, bus.speedKmh || 30);
      let nextDist = proj.distanceFromStartKm + speedKmh * deltaHours;
      if (nextDist >= totalLen) {
        direction = direction === 'outbound' ? 'inbound' : 'outbound';
        polyline = getCorridorPolyline(bus.routeId, direction);
        nextDist = 0;
      }
      const nextPos = interpolateAlongPolyline(polyline, nextDist);
      store.publishBus({
        ...bus,
        direction,
        destinationLabel:
          direction === 'outbound'
            ? corridor.outboundTerminal
            : corridor.inboundTerminal,
        lat: Number(nextPos.lat.toFixed(6)),
        lng: Number(nextPos.lng.toFixed(6)),
        speedKmh,
        timestamp: nowMs,
      });
    }
  };

  return {
    start() {
      if (timer) return;
      if (store.getBuses().length === 0) {
        seedStore();
      }
      timer = setInterval(() => tick(tickMs), tickMs);
    },
    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    },
    tick,
    reset(nowMs = Date.now()) {
      states = buildInitialStates();
      for (const packet of createInitialFleetPackets(nowMs)) {
        store.publishBus(packet);
      }
    },
  };
}
