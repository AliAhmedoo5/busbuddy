import { describe, expect, it } from 'vitest';
import {
  computeFleetKpis,
  detectFleetAlerts,
  isBusStale,
} from '../fleetAlerts';
import { CORRIDORS, STOPS } from '../catalog';
import {
  getBusBearingDegrees,
  getCorridorPolyline,
  interpolateAlongPolyline,
} from '../geo';
import type { ControlState, TelemetryPacket } from '../types';

const NOW = 1_735_065_600_000;

function makeBus(overrides: Partial<TelemetryPacket> = {}): TelemetryPacket {
  const routeId = overrides.routeId ?? 'R2';
  const corridor = CORRIDORS[routeId];
  const stop = STOPS[corridor.stops[1]];
  return {
    busId: 'R2-04',
    routeId,
    routeName: corridor.name,
    fleetType: corridor.fleetType,
    direction: 'outbound',
    destinationLabel: corridor.outboundTerminal,
    lat: stop.lat,
    lng: stop.lng,
    speedKmh: 30,
    gpsSource: 'route-replay',
    boardedCount: 40,
    alightedCount: 5,
    occupancy: 35,
    seatedCapacity: corridor.fleetType === 'green-line' ? 40 : 31,
    maxCapacity: corridor.fleetType === 'green-line' ? 150 : 80,
    countingMode: 'doorway',
    fps: 15,
    source: 'demo-replay',
    timestamp: NOW,
    ...overrides,
  };
}

const EMPTY_CONTROL: ControlState = { resetEpoch: 0, reliefBuses: [] };

describe('Fleet Alert engine', () => {
  it('flags Overcrowding strictly above 85% of maxCapacity for PBS and Green Line', () => {
    const pbsAtLimit = makeBus({ busId: 'R2-01', occupancy: 68, maxCapacity: 80 });
    const pbsOver = makeBus({ busId: 'R2-02', occupancy: 69, maxCapacity: 80 });
    const glAtLimit = makeBus({
      busId: 'GL-01',
      routeId: 'GL',
      fleetType: 'green-line',
      occupancy: 127,
      seatedCapacity: 40,
      maxCapacity: 150,
    });
    const glOver = makeBus({
      busId: 'GL-02',
      routeId: 'GL',
      fleetType: 'green-line',
      occupancy: 128,
      seatedCapacity: 40,
      maxCapacity: 150,
    });

    const alerts = detectFleetAlerts(
      [pbsAtLimit, pbsOver, glAtLimit, glOver],
      EMPTY_CONTROL,
      NOW
    );
    const overAlerts = alerts.filter((a) => a.type === 'overcrowding');
    expect(overAlerts.map((a) => a.busIds[0]).sort()).toEqual(['GL-02', 'R2-02']);
    expect(overAlerts.every((a) => a.severity === 'critical')).toBe(true);
    expect(overAlerts.every((a) => a.canDispatchRelief === true)).toBe(true);
  });

  it('marks relief dispatch unavailable once the corridor relief bus is active', () => {
    const pbsOver = makeBus({ busId: 'R2-04', occupancy: 72, maxCapacity: 80 });
    const alertsWithControl = detectFleetAlerts(
      [pbsOver],
      { resetEpoch: 0, reliefBuses: ['R2-RELIEF'] },
      NOW
    );
    expect(alertsWithControl[0].canDispatchRelief).toBe(false);
    expect(alertsWithControl[0].reliefBusId).toBe('R2-RELIEF');
  });

  it('detects Bus Bunching (< 800m, same corridor & direction) and identifies the trailing bus', () => {
    const poly = getCorridorPolyline('R2', 'outbound');
    const trailingPos = interpolateAlongPolyline(poly, 2.0);
    const leadingPos = interpolateAlongPolyline(poly, 2.5); // 500m ahead
    const farPos = interpolateAlongPolyline(poly, 3.5); // 1500m ahead

    const trailing = makeBus({ busId: 'R2-04', lat: trailingPos.lat, lng: trailingPos.lng });
    const leading = makeBus({ busId: 'R2-09', lat: leadingPos.lat, lng: leadingPos.lng });
    const oppositeDir = makeBus({
      busId: 'R2-05',
      direction: 'inbound',
      lat: trailingPos.lat,
      lng: trailingPos.lng,
    });
    const farBus = makeBus({ busId: 'R2-12', lat: farPos.lat, lng: farPos.lng });

    const alerts = detectFleetAlerts([leading, trailing, oppositeDir, farBus], EMPTY_CONTROL, NOW);
    const bunching = alerts.filter((a) => a.type === 'bus-bunching');
    expect(bunching).toHaveLength(1);
    expect(bunching[0].severity).toBe('warning');
    expect(bunching[0].trailingBusId).toBe('R2-04');
    expect(bunching[0].recommendation).toMatch(/Hold trailing bus R2-04/i);
    expect(bunching[0].distanceMeters).toBeLessThan(800);
  });

  it('detects Stale Sensor strictly after 30s without a heartbeat', () => {
    const fresh = makeBus({ busId: 'R2-01', timestamp: NOW - 30_000 });
    const stale = makeBus({ busId: 'R2-02', timestamp: NOW - 31_000 });

    expect(isBusStale(fresh, NOW)).toBe(false);
    expect(isBusStale(stale, NOW)).toBe(true);

    const alerts = detectFleetAlerts([fresh, stale], EMPTY_CONTROL, NOW);
    const staleAlerts = alerts.filter((a) => a.type === 'stale-sensor');
    expect(staleAlerts).toHaveLength(1);
    expect(staleAlerts[0].busIds).toEqual(['R2-02']);
    expect(staleAlerts[0].severity).toBe('info');
    expect(staleAlerts[0].staleSeconds).toBe(31);
  });

  it('computes accurate fleet KPIs and corridor health percentage', () => {
    const poly = getCorridorPolyline('R2', 'outbound');
    const p1 = interpolateAlongPolyline(poly, 2.0);
    const p2 = interpolateAlongPolyline(poly, 2.4);

    const buses = [
      makeBus({ busId: 'R2-04', occupancy: 74, lat: p1.lat, lng: p1.lng }),
      makeBus({ busId: 'R2-09', occupancy: 20, lat: p2.lat, lng: p2.lng }),
      makeBus({ busId: 'R3-03', routeId: 'R3', occupancy: 15, timestamp: NOW - 45_000 }),
    ];
    const alerts = detectFleetAlerts(buses, EMPTY_CONTROL, NOW);
    const kpis = computeFleetKpis(buses, alerts, NOW);

    expect(kpis).toEqual({
      activeBusesCount: 2,
      staleBusesCount: 1,
      totalFleetCount: 3,
      totalLiveRiders: 109,
      openAlertsCount: 3,
      criticalAlertsCount: 1,
      bunchingAlertsCount: 1,
      staleAlertsCount: 1,
      corridorHealthPct: 75, // 100 - 12 - 8 - 5
    });
  });

  it('computes directional bearing along the corridor segment', () => {
    const bus = makeBus({ routeId: 'GL', direction: 'outbound' });
    const bearingOut = getBusBearingDegrees(bus);
    const bearingIn = getBusBearingDegrees({ ...bus, direction: 'inbound' });
    expect(bearingOut).toBeGreaterThanOrEqual(0);
    expect(bearingOut).toBeLessThan(360);
    expect(Math.abs(bearingOut - bearingIn)).toBeGreaterThan(90);
  });
});
