import { describe, expect, it, vi } from 'vitest';
import { CORRIDORS, FLEET_SPECS, LANDMARKS, STOPS } from '../catalog';
import { createFleetReplayEngine } from '../../store/fleetReplay';
import { createLocalTelemetryStore, type BroadcastChannelLike } from '../../store/telemetryStore';
import { haversineMeters, remainingDistanceToStopKm } from '../geo';

describe('Karachi transit catalog', () => {
  it('defines all 6 bidirectional Corridors with Pink Bus flags on R2, R3, R9', () => {
    expect(Object.keys(CORRIDORS).sort()).toEqual(['GL', 'R1', 'R2', 'R3', 'R4', 'R9']);
    expect(CORRIDORS.R2.hasPinkBus).toBe(true);
    expect(CORRIDORS.R3.hasPinkBus).toBe(true);
    expect(CORRIDORS.R9.hasPinkBus).toBe(true);
    expect(CORRIDORS.GL.hasPinkBus).toBe(false);
    expect(CORRIDORS.R1.hasPinkBus).toBe(false);
    expect(CORRIDORS.R4.hasPinkBus).toBe(false);
  });

  it('enforces verified fleet specifications for PBS and Green Line BRT', () => {
    expect(FLEET_SPECS.pbs).toMatchObject({
      seatedCapacity: 31,
      standingCapacity: 49,
      maxCapacity: 80,
      overloadClamp: 105,
    });
    expect(FLEET_SPECS['green-line']).toMatchObject({
      seatedCapacity: 40,
      standingCapacity: 110,
      maxCapacity: 150,
      overloadClamp: 195,
    });
  });

  it('includes Urdu script names on every stop and 10 curated landmarks', () => {
    expect(LANDMARKS).toHaveLength(10);
    for (const stop of Object.values(STOPS)) {
      expect(stop.urduName.length).toBeGreaterThan(0);
      expect(stop.lat).toBeGreaterThan(24.7);
      expect(stop.lng).toBeGreaterThan(66.9);
    }
    for (const corridor of Object.values(CORRIDORS)) {
      for (const stopId of corridor.stops) {
        expect(STOPS[stopId]).toBeDefined();
      }
    }
  });
});

describe('Local TelemetryStore and 4-bus fleet replay', () => {
  it('starts immediately with 4 live replay buses on GL, R1, R2, R3', () => {
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const buses = store.getBuses();
    expect(buses).toHaveLength(4);
    expect(buses.map((b) => b.routeId).sort()).toEqual(['GL', 'R1', 'R2', 'R3']);
    for (const bus of buses) {
      expect(bus.source).toBe('demo-replay');
      expect(JSON.stringify(bus).length).toBeLessThan(400);
    }
    store.dispose();
  });

  it('advances replay buses smoothly without overwriting active live-sensor buses', () => {
    const now = 1_735_065_600_000;
    const store = createLocalTelemetryStore({ createChannel: () => null, nowMs: now });
    const engine = createFleetReplayEngine(store);

    const beforeR2 = store.getBus('R2-04')!;
    const beforeGL = store.getBus('GL-02')!;

    store.publishBus({
      ...beforeR2,
      source: 'live-sensor',
      occupancy: 77,
      timestamp: now + 1000,
    });

    engine.tick(10_000, now + 10_000);

    const afterR2 = store.getBus('R2-04')!;
    const afterGL = store.getBus('GL-02')!;
    expect(afterR2.source).toBe('live-sensor');
    expect(afterR2.occupancy).toBe(77);
    expect(haversineMeters(beforeGL, afterGL)).toBeGreaterThan(10);
    store.dispose();
  });

  it('caps relief bus dispatch to 1 per Corridor per session and resets cleanly', () => {
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const first = store.dispatchReliefBus('R2');
    const second = store.dispatchReliefBus('R2');
    expect(first?.busId).toBe('R2-RELIEF');
    expect(first?.occupancy).toBe(0);
    expect(second).toBeNull();
    expect(store.getControlState().reliefBuses).toEqual(['R2-RELIEF']);

    store.triggerReset();
    expect(store.getBus('R2-RELIEF')).toBeUndefined();
    expect(store.getControlState().resetEpoch).toBe(1);
    expect(store.getControlState().reliefBuses).toEqual([]);
    expect(store.getBuses()).toHaveLength(4);
    store.dispose();
  });

  it('syncs packets across BroadcastChannel peers', () => {
    const posted: unknown[] = [];
    const mockChannel: BroadcastChannelLike = {
      postMessage: vi.fn((msg) => posted.push(msg)),
      close: vi.fn(),
      onmessage: null,
    };
    const store = createLocalTelemetryStore({ createChannel: () => mockChannel });
    const bus = store.getBus('R2-04')!;
    store.publishBus({ ...bus, occupancy: 66, source: 'live-sensor' });
    expect(posted.length).toBeGreaterThan(0);

    const incoming = {
      type: 'bus',
      packet: { ...bus, busId: 'R1-07', occupancy: 12 },
    };
    mockChannel.onmessage?.({ data: incoming } as MessageEvent<unknown>);
    expect(store.getBus('R1-07')?.occupancy).toBe(12);
    store.dispose();
  });

  it('computes remaining polyline distance to a downstream stop', () => {
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const r2 = store.getBus('R2-04')!;
    const distToNumaish = remainingDistanceToStopKm('R2', 'outbound', r2, 'numaish');
    const distToBaloch = remainingDistanceToStopKm('R2', 'outbound', r2, 'baloch-colony');
    expect(distToNumaish).not.toBeNull();
    expect(distToNumaish!).toBeGreaterThan(1.0);
    expect(distToNumaish!).toBeLessThan(2.5);
    expect(distToBaloch).not.toBeNull();
    expect(distToBaloch!).toBeGreaterThan(distToNumaish!);
    expect(distToBaloch!).toBeLessThan(8.0);
    store.dispose();
  });
});
