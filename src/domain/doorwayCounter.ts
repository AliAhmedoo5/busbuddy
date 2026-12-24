import { FLEET_SPECS } from './catalog';
import type { FleetType, TelemetryPacket } from './types';

export type TripwireOrientation = 'horizontal' | 'vertical';

export interface CentroidDetection {
  x: number;
  y: number;
  score?: number;
  bbox?: [number, number, number, number];
}

export type Side = 'a' | 'b';

export interface TrackedPerson {
  id: number;
  x: number;
  y: number;
  lastSeenMs: number;
  lastStableSide: Side | null;
  lastCrossingMs: number | null;
}

export interface CrossingEvent {
  trackId: number;
  direction: 'in' | 'out';
  timestampMs: number;
  x: number;
  y: number;
}

export interface DoorwayCounterConfig {
  fleetType: FleetType;
  orientation?: TripwireOrientation;
  swapInOut?: boolean;
  tripwirePosition?: number;
  deadZoneBand?: number;
  cooldownMs?: number;
  maxMatchDistance?: number;
  trackTimeoutMs?: number;
  initialOccupancy?: number;
  initialBoarded?: number;
  initialAlighted?: number;
}

export interface DoorwayCounterSnapshot {
  fleetType: FleetType;
  orientation: TripwireOrientation;
  swapInOut: boolean;
  tripwirePosition: number;
  deadZoneBand: number;
  cooldownMs: number;
  boardedCount: number;
  alightedCount: number;
  occupancy: number;
  seatedCapacity: number;
  maxCapacity: number;
  overloadClamp: number;
  activeTracks: TrackedPerson[];
  recentCrossings: CrossingEvent[];
}

export interface DoorwayCounter {
  processFrame(detections: CentroidDetection[], timestampMs: number): CrossingEvent[];
  applyOverride(delta: number): void;
  setOrientation(orientation: TripwireOrientation): void;
  setSwapInOut(swap: boolean): void;
  setFleetType(fleetType: FleetType): void;
  syncFromBus(bus: Pick<TelemetryPacket, 'fleetType' | 'occupancy' | 'boardedCount' | 'alightedCount'>): void;
  resetForTerminalReversal(): void;
  reset(): void;
  getSnapshot(): DoorwayCounterSnapshot;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createDoorwayCounter(config: DoorwayCounterConfig): DoorwayCounter {
  let fleetType: FleetType = config.fleetType;
  let orientation: TripwireOrientation = config.orientation ?? 'horizontal';
  let swapInOut = config.swapInOut ?? false;
  const tripwirePosition = config.tripwirePosition ?? 0.5;
  const deadZoneBand = config.deadZoneBand ?? 0.12;
  const cooldownMs = config.cooldownMs ?? 1200;
  const maxMatchDistance = config.maxMatchDistance ?? 0.25;
  const trackTimeoutMs = config.trackTimeoutMs ?? 2000;

  let nextTrackId = 1;
  let tracks: TrackedPerson[] = [];
  let recentCrossings: CrossingEvent[] = [];

  const getSpec = () => FLEET_SPECS[fleetType];
  let occupancy = clamp(Math.round(config.initialOccupancy ?? 0), 0, getSpec().overloadClamp);
  let boardedCount = Math.max(0, Math.round(config.initialBoarded ?? 0));
  let alightedCount = Math.max(0, Math.round(config.initialAlighted ?? 0));

  const classifySide = (d: CentroidDetection): Side | null => {
    const coord = orientation === 'horizontal' ? d.y : d.x;
    const halfBand = deadZoneBand / 2;
    if (coord < tripwirePosition - halfBand) return 'a';
    if (coord > tripwirePosition + halfBand) return 'b';
    return null;
  };

  const resolveCrossingDirection = (from: Side, to: Side): 'in' | 'out' | null => {
    if (from === to) return null;
    const rawIn = from === 'b' && to === 'a';
    if (rawIn) return swapInOut ? 'out' : 'in';
    return swapInOut ? 'in' : 'out';
  };

  return {
    processFrame(detections: CentroidDetection[], timestampMs: number): CrossingEvent[] {
      tracks = tracks.filter((t) => timestampMs - t.lastSeenMs <= trackTimeoutMs);

      const pairs: Array<{ trackIdx: number; detIdx: number; dist: number }> = [];
      for (let ti = 0; ti < tracks.length; ti++) {
        for (let di = 0; di < detections.length; di++) {
          const dx = tracks[ti].x - detections[di].x;
          const dy = tracks[ti].y - detections[di].y;
          const dist = Math.hypot(dx, dy);
          if (dist <= maxMatchDistance) {
            pairs.push({ trackIdx: ti, detIdx: di, dist });
          }
        }
      }
      pairs.sort((a, b) => a.dist - b.dist);

      const matchedTracks = new Set<number>();
      const matchedDets = new Set<number>();
      const emitted: CrossingEvent[] = [];
      const spec = getSpec();

      for (const pair of pairs) {
        if (matchedTracks.has(pair.trackIdx) || matchedDets.has(pair.detIdx)) continue;
        matchedTracks.add(pair.trackIdx);
        matchedDets.add(pair.detIdx);

        const track = tracks[pair.trackIdx];
        const det = detections[pair.detIdx];
        track.x = det.x;
        track.y = det.y;
        track.lastSeenMs = timestampMs;

        const side = classifySide(det);
        if (side === null) continue;

        if (track.lastStableSide === null) {
          track.lastStableSide = side;
          continue;
        }

        if (side !== track.lastStableSide) {
          const inCooldown =
            track.lastCrossingMs !== null &&
            timestampMs - track.lastCrossingMs < cooldownMs;

          const prevSide = track.lastStableSide;
          track.lastStableSide = side;

          if (!inCooldown) {
            const direction = resolveCrossingDirection(prevSide, side);
            if (direction) {
              track.lastCrossingMs = timestampMs;
              if (direction === 'in') {
                boardedCount += 1;
                occupancy = clamp(occupancy + 1, 0, spec.overloadClamp);
              } else {
                alightedCount += 1;
                occupancy = clamp(occupancy - 1, 0, spec.overloadClamp);
              }
              const event: CrossingEvent = {
                trackId: track.id,
                direction,
                timestampMs,
                x: det.x,
                y: det.y,
              };
              emitted.push(event);
              recentCrossings = [event, ...recentCrossings].slice(0, 8);
            }
          }
        }
      }

      for (let di = 0; di < detections.length; di++) {
        if (matchedDets.has(di)) continue;
        const det = detections[di];
        tracks.push({
          id: nextTrackId++,
          x: det.x,
          y: det.y,
          lastSeenMs: timestampMs,
          lastStableSide: classifySide(det),
          lastCrossingMs: null,
        });
      }

      return emitted;
    },

    applyOverride(delta: number): void {
      const rounded = Math.round(delta);
      if (rounded === 0) return;
      const spec = getSpec();
      if (rounded > 0) {
        boardedCount += rounded;
      } else {
        alightedCount += Math.abs(rounded);
      }
      occupancy = clamp(occupancy + rounded, 0, spec.overloadClamp);
    },

    setOrientation(next: TripwireOrientation): void {
      if (orientation === next) return;
      orientation = next;
      tracks = [];
    },

    setSwapInOut(swap: boolean): void {
      swapInOut = swap;
    },

    setFleetType(next: FleetType): void {
      fleetType = next;
      occupancy = clamp(occupancy, 0, getSpec().overloadClamp);
    },

    syncFromBus(bus): void {
      fleetType = bus.fleetType;
      const spec = getSpec();
      occupancy = clamp(Math.round(bus.occupancy), 0, spec.overloadClamp);
      boardedCount = Math.max(0, Math.round(bus.boardedCount));
      alightedCount = Math.max(0, Math.round(bus.alightedCount));
      tracks = [];
    },

    resetForTerminalReversal(): void {
      occupancy = 0;
      boardedCount = 0;
      alightedCount = 0;
      tracks = [];
      recentCrossings = [];
    },

    reset(): void {
      occupancy = 0;
      boardedCount = 0;
      alightedCount = 0;
      tracks = [];
      recentCrossings = [];
    },

    getSnapshot(): DoorwayCounterSnapshot {
      const spec = getSpec();
      return {
        fleetType,
        orientation,
        swapInOut,
        tripwirePosition,
        deadZoneBand,
        cooldownMs,
        boardedCount,
        alightedCount,
        occupancy,
        seatedCapacity: spec.seatedCapacity,
        maxCapacity: spec.maxCapacity,
        overloadClamp: spec.overloadClamp,
        activeTracks: tracks.map((t) => ({ ...t })),
        recentCrossings: recentCrossings.map((e) => ({ ...e })),
      };
    },
  };
}
