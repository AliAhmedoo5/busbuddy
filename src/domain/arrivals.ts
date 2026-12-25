import { CORRIDORS, FLEET_SPECS, STOPS } from './catalog.js';
import { classifyCrowdTier } from './crowdTier.js';
import { isKarachiPeakHour } from '../services/rickshaw.js';
import {
  getCorridorPolyline,
  haversineMeters,
  projectOntoPolyline,
  remainingDistanceToStopKm,
} from './geo.js';
import type {
  ArrivalItem,
  CorridorId,
  Direction,
  DirectionFilter,
  FreshnessInfo,
  LatLng,
  TelemetryPacket,
} from './types';

export const LIVE_FRESHNESS_WINDOW_MS = 30_000;
export const INDOOR_GPS_THRESHOLD_KM = 2.0;

export function getFreshnessInfo(
  source: TelemetryPacket['source'],
  timestampMs: number,
  nowMs = Date.now()
): FreshnessInfo {
  const ageSeconds = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));

  if (source === 'live-sensor' && ageSeconds <= 30) {
    return {
      source,
      label: `Live Verified (${ageSeconds}s ago)`,
      isLiveVerified: true,
      ageSeconds,
    };
  }

  if (source === 'demo-replay') {
    return {
      source,
      label: 'Simulated Live',
      isLiveVerified: false,
      ageSeconds,
    };
  }

  return {
    source: 'scheduled',
    label: 'Scheduled Est.',
    isLiveVerified: false,
    ageSeconds,
  };
}

export function detectAtStop(
  bus: Pick<TelemetryPacket, 'routeId' | 'lat' | 'lng' | 'speedKmh'>
): { stopId: string; stopName: string; label: string } | null {
  if (bus.speedKmh >= 5) return null;
  const corridor = CORRIDORS[bus.routeId];
  let nearest: { stopId: string; stopName: string; distM: number } | null = null;

  for (const stopId of corridor.stops) {
    const stop = STOPS[stopId];
    const distM = haversineMeters(bus, stop);
    if (distM < 100 && (!nearest || distM < nearest.distM)) {
      nearest = { stopId, stopName: stop.name, distM };
    }
  }

  if (!nearest) return null;
  return {
    stopId: nearest.stopId,
    stopName: nearest.stopName,
    label: `At Stop: ${nearest.stopName}`,
  };
}

export function evaluateIndoorGps(
  rawCoords: LatLng,
  corridorId: CorridorId,
  lastPolylinePos: LatLng
): {
  position: LatLng;
  isIndoorSpeedOnly: boolean;
  gpsSource: 'real-gps' | 'indoor-speed-only';
  label: string | null;
} {
  const polyline = getCorridorPolyline(corridorId, 'outbound');
  const projection = projectOntoPolyline(rawCoords, polyline);

  if (projection.distanceToLineKm > INDOOR_GPS_THRESHOLD_KM) {
    return {
      position: { ...lastPolylinePos },
      isIndoorSpeedOnly: true,
      gpsSource: 'indoor-speed-only',
      label: 'GPS Speed Only (Indoor)',
    };
  }

  return {
    position: projection.point,
    isIndoorSpeedOnly: false,
    gpsSource: 'real-gps',
    label: null,
  };
}

export function computeEtaSeconds(
  remainingDistanceKm: number,
  speedKmh: number,
  rainBufferMin = 0
): number {
  const effectiveSpeedKmh = Math.max(speedKmh, 15);
  const travelMinutes = (Math.max(0, remainingDistanceKm) / effectiveSpeedKmh) * 60;
  return Math.max(0, Math.round((travelMinutes + Math.max(0, rainBufferMin)) * 60));
}

export function formatLedEta(etaSeconds: number, isAtStop = false): string {
  if (isAtStop) return 'AT STOP';
  const clamped = Math.max(0, Math.round(etaSeconds));
  if (clamped < 120) {
    return `IN ${clamped}S`;
  }
  const mins = Math.ceil(clamped / 60);
  return `${String(mins).padStart(2, '0')} MIN`;
}

export function getArrivalsForStop(
  stopId: string,
  buses: TelemetryPacket[],
  options: {
    directionFilter?: DirectionFilter;
    rainBufferMin?: number;
    nowMs?: number;
    isPeakHour?: boolean;
  } = {}
): ArrivalItem[] {
  const stop = STOPS[stopId];
  if (!stop) return [];

  const directionFilter = options.directionFilter ?? 'all';
  const rainBufferMin = options.rainBufferMin ?? 0;
  const nowMs = options.nowMs ?? Date.now();
  const isPeakHour = options.isPeakHour ?? isKarachiPeakHour(nowMs);

  const items: ArrivalItem[] = [];
  const activeCorridors = new Set<CorridorId>();

  for (const bus of buses) {
    const corridor = CORRIDORS[bus.routeId];
    if (!corridor.stops.includes(stopId)) continue;
    if (directionFilter !== 'all' && bus.direction !== directionFilter) continue;

    const atStop = detectAtStop(bus);
    const isAtThisStop = atStop?.stopId === stopId;
    const remainingKm = isAtThisStop
      ? 0
      : remainingDistanceToStopKm(bus.routeId, bus.direction, bus, stopId);

    if (remainingKm === null) continue;

    activeCorridors.add(bus.routeId);
    const etaSeconds = isAtThisStop
      ? 0
      : computeEtaSeconds(remainingKm, bus.speedKmh, rainBufferMin);
    const etaMinutes = isAtThisStop ? 0 : Math.ceil(etaSeconds / 60);
    const crowdTier = classifyCrowdTier(bus.occupancy, bus.fleetType);
    const freshness = getFreshnessInfo(bus.source, bus.timestamp, nowMs);

    items.push({
      id: `${bus.busId}-${stopId}`,
      busId: bus.busId,
      routeId: bus.routeId,
      routeName: bus.routeName,
      fleetType: bus.fleetType,
      hasPinkBus: corridor.hasPinkBus,
      direction: bus.direction,
      destinationLabel: bus.destinationLabel,
      stopId,
      stopName: stop.name,
      distanceKm: Number(remainingKm.toFixed(2)),
      etaSeconds,
      etaMinutes,
      ledText: formatLedEta(etaSeconds, isAtThisStop),
      isAtStop: isAtThisStop,
      atStopLabel: isAtThisStop ? atStop.label : null,
      speedKmh: bus.speedKmh,
      occupancy: bus.occupancy,
      seatedCapacity: bus.seatedCapacity,
      maxCapacity: bus.maxCapacity,
      crowdTier,
      freshness,
      gpsSource: bus.gpsSource,
      isScheduledOnly: false,
    });
  }

  // Add Scheduled Est. headway items for corridors serving this stop with no live bus approaching
  const servingCorridors = (Object.keys(CORRIDORS) as CorridorId[]).filter((cid) =>
    CORRIDORS[cid].stops.includes(stopId)
  );

  for (const corridorId of servingCorridors) {
    if (activeCorridors.has(corridorId)) continue;
    const corridor = CORRIDORS[corridorId];
    const spec = FLEET_SPECS[corridor.fleetType];
    const headwayMin = isPeakHour
      ? corridor.peakHeadwayMin
      : corridor.offPeakHeadwayMin;
    const etaSeconds = (headwayMin + rainBufferMin) * 60;
    const direction: Direction = directionFilter === 'inbound' ? 'inbound' : 'outbound';
    const destinationLabel =
      direction === 'outbound'
        ? corridor.outboundTerminal
        : corridor.inboundTerminal;
    const estOccupancy = Math.round(spec.seatedCapacity * 0.75);

    items.push({
      id: `sched-${corridorId}-${direction}-${stopId}`,
      busId: `${corridorId}-SCH`,
      routeId: corridorId,
      routeName: corridor.name,
      fleetType: corridor.fleetType,
      hasPinkBus: corridor.hasPinkBus,
      direction,
      destinationLabel,
      stopId,
      stopName: stop.name,
      distanceKm: Number(((headwayMin / 60) * 24).toFixed(2)),
      etaSeconds,
      etaMinutes: headwayMin + rainBufferMin,
      ledText: formatLedEta(etaSeconds, false),
      isAtStop: false,
      atStopLabel: null,
      speedKmh: 24,
      occupancy: estOccupancy,
      seatedCapacity: spec.seatedCapacity,
      maxCapacity: spec.maxCapacity,
      crowdTier: classifyCrowdTier(estOccupancy, corridor.fleetType),
      freshness: {
        source: 'scheduled',
        label: 'Scheduled Est.',
        isLiveVerified: false,
        ageSeconds: 0,
      },
      gpsSource: 'route-replay',
      isScheduledOnly: true,
    });
  }

  return items.sort((a, b) => a.etaSeconds - b.etaSeconds);
}
