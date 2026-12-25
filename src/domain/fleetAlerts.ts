import { CORRIDORS } from './catalog';
import { getCorridorPolyline, haversineMeters, projectOntoPolyline } from './geo';
import type {
  ControlState,
  FleetAlert,
  FleetAlertSeverity,
  FleetKpis,
  TelemetryPacket,
} from './types';

export const OVERCROWDING_RATIO = 0.85;
export const BUNCHING_DISTANCE_METERS = 800;
export const STALE_SENSOR_WINDOW_MS = 30_000;

const SEVERITY_RANK: Record<FleetAlertSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

export function isBusStale(
  bus: Pick<TelemetryPacket, 'timestamp'>,
  nowMs = Date.now()
): boolean {
  return nowMs - bus.timestamp > STALE_SENSOR_WINDOW_MS;
}

export function detectFleetAlerts(
  buses: TelemetryPacket[],
  control: ControlState,
  nowMs = Date.now()
): FleetAlert[] {
  const alerts: FleetAlert[] = [];
  const busIdsPresent = new Set(buses.map((b) => b.busId));

  // 1. Overcrowding alerts (> 85% of maxCapacity)
  for (const bus of buses) {
    if (bus.maxCapacity <= 0) continue;
    if (bus.occupancy > bus.maxCapacity * OVERCROWDING_RATIO) {
      const pct = Math.round((bus.occupancy / bus.maxCapacity) * 100);
      const reliefBusId = `${bus.routeId}-RELIEF`;
      const canDispatchRelief =
        !control.reliefBuses.includes(reliefBusId) && !busIdsPresent.has(reliefBusId);
      const corridor = CORRIDORS[bus.routeId];
      alerts.push({
        id: `overcrowding-${bus.busId}`,
        type: 'overcrowding',
        severity: 'critical',
        routeId: bus.routeId,
        busIds: [bus.busId],
        title: `${bus.busId} Overcrowding (${pct}%)`,
        description: `${bus.occupancy}/${bus.maxCapacity} onboard on ${corridor.shortName} towards ${bus.destinationLabel}.`,
        recommendation: canDispatchRelief
          ? `Dispatch ${reliefBusId} to relieve demand on ${corridor.shortName}.`
          : `Relief bus ${reliefBusId} already active on ${corridor.shortName}.`,
        canDispatchRelief,
        reliefBusId,
      });
    }
  }

  // 2. Bus Bunching alerts (2 buses on same corridor & direction within < 800m)
  const ordered = [...buses].sort((a, b) => a.busId.localeCompare(b.busId));
  for (let i = 0; i < ordered.length; i += 1) {
    for (let j = i + 1; j < ordered.length; j += 1) {
      const a = ordered[i];
      const b = ordered[j];
      if (a.routeId !== b.routeId || a.direction !== b.direction) continue;
      const distM = haversineMeters(a, b);
      if (distM >= BUNCHING_DISTANCE_METERS) continue;

      const polyline = getCorridorPolyline(a.routeId, a.direction);
      const projA = projectOntoPolyline(a, polyline);
      const projB = projectOntoPolyline(b, polyline);

      let trailingBusId: string;
      if (projA.distanceFromStartKm < projB.distanceFromStartKm) {
        trailingBusId = a.busId;
      } else if (projB.distanceFromStartKm < projA.distanceFromStartKm) {
        trailingBusId = b.busId;
      } else {
        trailingBusId = a.busId.localeCompare(b.busId) <= 0 ? a.busId : b.busId;
      }

      const roundedDist = Math.round(distM);
      const corridor = CORRIDORS[a.routeId];
      alerts.push({
        id: `bunching-${a.busId}-${b.busId}`,
        type: 'bus-bunching',
        severity: 'warning',
        routeId: a.routeId,
        busIds: [a.busId, b.busId],
        title: `Bus Bunching on ${corridor.shortName}`,
        description: `${a.busId} & ${b.busId} are ${roundedDist}m apart heading ${a.direction} towards ${a.destinationLabel}.`,
        recommendation: `Hold trailing bus ${trailingBusId} for 2–3 min to restore headway`,
        distanceMeters: roundedDist,
        trailingBusId,
      });
    }
  }

  // 3. Stale Sensor alerts (> 30s since last heartbeat)
  for (const bus of buses) {
    if (!isBusStale(bus, nowMs)) continue;
    const staleSeconds = Math.max(31, Math.floor((nowMs - bus.timestamp) / 1000));
    const corridor = CORRIDORS[bus.routeId];
    alerts.push({
      id: `stale-${bus.busId}`,
      type: 'stale-sensor',
      severity: 'info',
      routeId: bus.routeId,
      busIds: [bus.busId],
      title: `${bus.busId} Stale Sensor`,
      description: `No telemetry packet received for ${staleSeconds}s on ${corridor.shortName}.`,
      recommendation:
        'Sensor dimmed on fleet map; verify doorway power or mobile signal',
      staleSeconds,
    });
  }

  return alerts.sort((a, b) => {
    const rankDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (rankDiff !== 0) return rankDiff;
    return a.id.localeCompare(b.id);
  });
}

export function computeFleetKpis(
  buses: TelemetryPacket[],
  alerts: FleetAlert[],
  nowMs = Date.now()
): FleetKpis {
  let staleBusesCount = 0;
  let totalLiveRiders = 0;

  for (const bus of buses) {
    if (isBusStale(bus, nowMs)) {
      staleBusesCount += 1;
    }
    totalLiveRiders += Math.max(0, bus.occupancy);
  }

  const totalFleetCount = buses.length;
  const activeBusesCount = totalFleetCount - staleBusesCount;
  const criticalAlertsCount = alerts.filter((a) => a.type === 'overcrowding').length;
  const bunchingAlertsCount = alerts.filter((a) => a.type === 'bus-bunching').length;
  const staleAlertsCount = alerts.filter((a) => a.type === 'stale-sensor').length;
  const corridorHealthPct = Math.max(
    0,
    Math.min(
      100,
      100 - criticalAlertsCount * 12 - bunchingAlertsCount * 8 - staleAlertsCount * 5
    )
  );

  return {
    activeBusesCount,
    staleBusesCount,
    totalFleetCount,
    totalLiveRiders,
    openAlertsCount: alerts.length,
    criticalAlertsCount,
    bunchingAlertsCount,
    staleAlertsCount,
    corridorHealthPct,
  };
}
