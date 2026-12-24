import { CORRIDORS, FLEET_SPECS, STOPS } from './catalog.js';
import { getArrivalsForStop } from './arrivals.js';
import { classifyCrowdTier, worstCrowdTier } from './crowdTier.js';
import { calculateBusLegFarePkr, calculateFeederLeg } from './fares.js';
import { distanceBetweenStopsOnCorridorKm } from './geo.js';
import { resolvePlace, type ResolvedPlace } from './placeResolver.js';
import { isKarachiPeakHour } from '../services/rickshaw.js';
import type {
  BusLeg,
  CorridorId,
  Direction,
  TelemetryPacket,
  TripOption,
} from './types';

export const TRANSFER_TIME_MIN = 4;

interface DirectSegment {
  routeId: CorridorId;
  fromStopId: string;
  toStopId: string;
  direction: Direction;
  distanceKm: number;
}

function findDirectSegments(fromStopId: string, toStopId: string): DirectSegment[] {
  if (fromStopId === toStopId) return [];
  const results: DirectSegment[] = [];

  for (const corridor of Object.values(CORRIDORS)) {
    const fromIdx = corridor.stops.indexOf(fromStopId);
    const toIdx = corridor.stops.indexOf(toStopId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) continue;

    const direction: Direction = toIdx > fromIdx ? 'outbound' : 'inbound';
    const distanceKm = distanceBetweenStopsOnCorridorKm(
      corridor.id,
      fromStopId,
      toStopId
    );
    if (distanceKm !== null) {
      results.push({
        routeId: corridor.id,
        fromStopId,
        toStopId,
        direction,
        distanceKm,
      });
    }
  }

  return results;
}

function buildBusLeg(
  segment: DirectSegment,
  buses: TelemetryPacket[],
  options: { rainBufferMin: number; nowMs: number; isPeakHour: boolean }
): BusLeg {
  const corridor = CORRIDORS[segment.routeId];
  const arrivals = getArrivalsForStop(segment.fromStopId, buses, {
    directionFilter: segment.direction,
    rainBufferMin: options.rainBufferMin,
    nowMs: options.nowMs,
    isPeakHour: options.isPeakHour,
  }).filter((a) => a.routeId === segment.routeId);

  const chosen = arrivals[0];
  const waitMin = chosen
    ? chosen.etaMinutes
    : options.isPeakHour
      ? corridor.peakHeadwayMin
      : corridor.offPeakHeadwayMin;
  const rideSpeed = corridor.fleetType === 'green-line' ? 28 : 22;
  const rideMin =
    Math.max(2, Math.round((segment.distanceKm / rideSpeed) * 60)) +
    options.rainBufferMin;
  const farePkr = calculateBusLegFarePkr(corridor.fleetType, segment.distanceKm);

  const spec = FLEET_SPECS[corridor.fleetType];
  const fallbackOccupancy = Math.round(spec.seatedCapacity * 0.75);

  return {
    routeId: corridor.id,
    routeName: corridor.name,
    fleetType: corridor.fleetType,
    hasPinkBus: corridor.hasPinkBus,
    fromStopId: segment.fromStopId,
    toStopId: segment.toStopId,
    direction: segment.direction,
    destinationLabel:
      segment.direction === 'outbound'
        ? corridor.outboundTerminal
        : corridor.inboundTerminal,
    distanceKm: Number(segment.distanceKm.toFixed(2)),
    waitMin,
    rideMin,
    farePkr,
    crowdTier: chosen?.crowdTier ?? classifyCrowdTier(fallbackOccupancy, corridor.fleetType),
    occupancy: chosen?.occupancy ?? fallbackOccupancy,
    maxCapacity: chosen?.maxCapacity ?? spec.maxCapacity,
    freshness: chosen?.freshness ?? {
      source: 'scheduled',
      label: 'Scheduled Est.',
      isLiveVerified: false,
      ageSeconds: 0,
    },
    busId: chosen?.busId ?? `${corridor.id}-SCH`,
  };
}

export interface PlanTripOptions {
  rainBufferMin?: number;
  nowMs?: number;
  isPeakHour?: boolean;
}

export function planTrip(
  originInput: string | ResolvedPlace,
  destinationInput: string | ResolvedPlace,
  buses: TelemetryPacket[],
  options: PlanTripOptions = {}
): TripOption[] {
  const origin =
    typeof originInput === 'string' ? resolvePlace(originInput) : originInput;
  const destination =
    typeof destinationInput === 'string'
      ? resolvePlace(destinationInput)
      : destinationInput;
  if (!origin || !destination || origin.id === destination.id) {
    return [];
  }

  const nowMs = options.nowMs ?? Date.now();
  const opts = {
    rainBufferMin: options.rainBufferMin ?? 0,
    nowMs,
    isPeakHour: options.isPeakHour ?? isKarachiPeakHour(nowMs),
  };

  const originStop = STOPS[origin.nearestStopId];
  const destStop = STOPS[destination.nearestStopId];
  if (!originStop || !destStop) return [];

  const originFeeder =
    origin.kind === 'landmark' && origin.feederDistanceKm > 0
      ? calculateFeederLeg({
          kind: 'origin',
          placeName: origin.name,
          stopId: originStop.id,
          stopName: originStop.name,
          distanceKm: origin.feederDistanceKm,
        })
      : null;

  const destinationFeeder =
    destination.kind === 'landmark' && destination.feederDistanceKm > 0
      ? calculateFeederLeg({
          kind: 'destination',
          placeName: destination.name,
          stopId: destStop.id,
          stopName: destStop.name,
          distanceKm: destination.feederDistanceKm,
        })
      : null;

  const buildOption = (
    legs: BusLeg[],
    transferStopId: string | null,
    id: string
  ): TripOption => {
    const transferTimeMin = transferStopId ? TRANSFER_TIME_MIN : 0;
    const totalWaitMin = legs.reduce((sum, l) => sum + l.waitMin, 0);
    const totalRideMin = legs.reduce((sum, l) => sum + l.rideMin, 0);
    const feederTimeMin =
      (originFeeder?.durationMin ?? 0) + (destinationFeeder?.durationMin ?? 0);
    const totalBusFarePkr = legs.reduce((sum, l) => sum + l.farePkr, 0);
    const totalFeederFarePkr =
      (originFeeder?.farePkr ?? 0) + (destinationFeeder?.farePkr ?? 0);

    return {
      id,
      originName: origin.name,
      destinationName: destination.name,
      originStopId: originStop.id,
      destinationStopId: destStop.id,
      transferStopId,
      originFeeder,
      destinationFeeder,
      legs,
      transferTimeMin,
      totalWaitMin,
      totalRideMin,
      totalDurationMin:
        feederTimeMin + totalWaitMin + totalRideMin + transferTimeMin,
      totalBusFarePkr,
      totalFeederFarePkr,
      totalCostPkr: totalBusFarePkr + totalFeederFarePkr,
      worstCrowdTier: worstCrowdTier(legs.map((l) => l.crowdTier)),
    };
  };

  const candidates: TripOption[] = [];

  // 1. Direct corridor segments
  const directs = findDirectSegments(originStop.id, destStop.id);
  for (const seg of directs) {
    const leg = buildBusLeg(seg, buses, opts);
    candidates.push(
      buildOption([leg], null, `direct-${seg.routeId}-${originStop.id}-${destStop.id}`)
    );
  }

  // 2. 1-transfer BFS across shared transfer stops
  if (originStop.id !== destStop.id) {
    const seenPairs = new Set<string>();
    for (const transferStop of Object.values(STOPS)) {
      if (transferStop.id === originStop.id || transferStop.id === destStop.id) {
        continue;
      }
      const firstSegs = findDirectSegments(originStop.id, transferStop.id);
      if (firstSegs.length === 0) continue;
      const secondSegs = findDirectSegments(transferStop.id, destStop.id);
      if (secondSegs.length === 0) continue;

      for (const s1 of firstSegs) {
        for (const s2 of secondSegs) {
          if (s1.routeId === s2.routeId) continue;
          const pairKey = `${s1.routeId}-${transferStop.id}-${s2.routeId}`;
          if (seenPairs.has(pairKey)) continue;
          seenPairs.add(pairKey);

          const leg1 = buildBusLeg(s1, buses, opts);
          const leg2 = buildBusLeg(s2, buses, opts);
          candidates.push(
            buildOption([leg1, leg2], transferStop.id, `transfer-${pairKey}`)
          );
        }
      }
    }
  }

  // Sort prioritizing direct routes (when similar time), then total duration and fare
  return candidates
    .sort((a, b) => {
      if (a.legs.length !== b.legs.length && Math.abs(a.totalDurationMin - b.totalDurationMin) <= 10) {
        return a.legs.length - b.legs.length;
      }
      if (a.totalDurationMin !== b.totalDurationMin) {
        return a.totalDurationMin - b.totalDurationMin;
      }
      return a.totalCostPkr - b.totalCostPkr;
    })
    .slice(0, 4);
}
