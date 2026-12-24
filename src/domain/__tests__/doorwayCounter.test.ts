import { describe, expect, it, vi } from 'vitest';
import { createDoorwayCounter } from '../doorwayCounter';
import { createRouteReplayTracker } from '../routeReplayTracker';
import { createSimulatedDoorway, toCentroidDetections } from '../simulatedDoorway';
import {
  createTelemetryPublisher,
  getTelemetryPacketByteSize,
  serializeTelemetryPacket,
} from '../telemetryPacket';
import type { TelemetryPacket } from '../types';

function makePacket(overrides: Partial<TelemetryPacket> = {}): TelemetryPacket {
  return {
    busId: 'R2-04',
    routeId: 'R2',
    routeName: 'Peoples Red Bus R2',
    fleetType: 'pbs',
    direction: 'outbound',
    destinationLabel: 'Indus Hospital',
    lat: 24.860123,
    lng: 67.072145,
    speedKmh: 34,
    gpsSource: 'route-replay',
    boardedCount: 18,
    alightedCount: 6,
    occupancy: 52,
    seatedCapacity: 31,
    maxCapacity: 80,
    countingMode: 'doorway',
    fps: 15,
    source: 'live-sensor',
    timestamp: 1_700_000_000_000,
    ...overrides,
  };
}

describe('Doorway Crossing Counter (Headless Seam)', () => {
  it('counts boarding (b -> a) as IN and alighting (a -> b) as OUT', () => {
    const counter = createDoorwayCounter({
      fleetType: 'pbs',
      initialOccupancy: 10,
      initialBoarded: 0,
      initialAlighted: 0,
    });

    // Person enters from bottom (b: y=0.72) -> dead zone (0.50) -> top (a: y=0.30)
    counter.processFrame([{ x: 0.5, y: 0.72 }], 0);
    counter.processFrame([{ x: 0.5, y: 0.5 }], 200);
    const boardEvents = counter.processFrame([{ x: 0.5, y: 0.3 }], 400);

    expect(boardEvents).toHaveLength(1);
    expect(boardEvents[0].direction).toBe('in');
    expect(counter.getSnapshot()).toMatchObject({
      boardedCount: 1,
      alightedCount: 0,
      occupancy: 11,
    });

    // Second person exits from top (a: y=0.28) -> dead zone (0.50) -> bottom (b: y=0.74)
    counter.processFrame([{ x: 0.2, y: 0.28 }], 500);
    counter.processFrame([{ x: 0.2, y: 0.5 }], 600);
    const alightEvents = counter.processFrame([{ x: 0.2, y: 0.74 }], 700);

    expect(alightEvents).toHaveLength(1);
    expect(alightEvents[0].direction).toBe('out');
    expect(counter.getSnapshot()).toMatchObject({
      boardedCount: 1,
      alightedCount: 1,
      occupancy: 10,
    });
  });

  it('suppresses hover jitter inside the 12% dead-zone band (0.44..0.56)', () => {
    const counter = createDoorwayCounter({
      fleetType: 'pbs',
      initialOccupancy: 20,
    });

    counter.processFrame([{ x: 0.5, y: 0.45 }], 0);
    counter.processFrame([{ x: 0.5, y: 0.55 }], 100);
    counter.processFrame([{ x: 0.5, y: 0.46 }], 200);
    counter.processFrame([{ x: 0.5, y: 0.54 }], 300);

    expect(counter.getSnapshot()).toMatchObject({
      boardedCount: 0,
      alightedCount: 0,
      occupancy: 20,
    });
  });

  it('enforces 1.2s per-track cooldown against rapid re-crossing jitter', () => {
    const counter = createDoorwayCounter({
      fleetType: 'pbs',
      initialOccupancy: 10,
    });

    // First crossing at t=300ms (counts)
    counter.processFrame([{ x: 0.5, y: 0.7 }], 0);
    counter.processFrame([{ x: 0.5, y: 0.5 }], 150);
    const first = counter.processFrame([{ x: 0.5, y: 0.3 }], 300);
    expect(first).toHaveLength(1);

    // Rapid bounce back within 1200ms (suppressed)
    counter.processFrame([{ x: 0.5, y: 0.5 }], 600);
    const suppressed = counter.processFrame([{ x: 0.5, y: 0.7 }], 900);
    expect(suppressed).toHaveLength(0);
    expect(counter.getSnapshot()).toMatchObject({
      boardedCount: 1,
      alightedCount: 0,
      occupancy: 11,
    });

    // Crossing again after cooldown elapsed (>= 1200ms from t=300) counts
    counter.processFrame([{ x: 0.5, y: 0.5 }], 1350);
    const afterCooldown = counter.processFrame([{ x: 0.5, y: 0.3 }], 1600);
    expect(afterCooldown).toHaveLength(1);
    expect(afterCooldown[0].direction).toBe('in');
    expect(counter.getSnapshot().boardedCount).toBe(2);
  });

  it('switches crossing axis cleanly on Horizontal <-> Vertical toggle without false triggers', () => {
    const counter = createDoorwayCounter({
      fleetType: 'pbs',
      orientation: 'horizontal',
      initialOccupancy: 5,
    });

    counter.processFrame([{ x: 0.7, y: 0.3 }], 0);
    counter.setOrientation('vertical');
    // First frame after orientation switch establishes track only (no false crossing)
    const none = counter.processFrame([{ x: 0.7, y: 0.3 }], 100);
    expect(none).toHaveLength(0);

    // Moving horizontally from x=0.7 -> x=0.5 -> x=0.3 crosses vertical tripwire as IN
    counter.processFrame([{ x: 0.5, y: 0.3 }], 250);
    const verticalIn = counter.processFrame([{ x: 0.3, y: 0.3 }], 400);
    expect(verticalIn).toHaveLength(1);
    expect(verticalIn[0].direction).toBe('in');
    expect(counter.getSnapshot().occupancy).toBe(6);
  });

  it('reverses polarity when Swap IN/OUT is enabled', () => {
    const counter = createDoorwayCounter({
      fleetType: 'pbs',
      swapInOut: true,
      initialOccupancy: 10,
    });

    // Normally b -> a is IN, but with swapInOut it is OUT
    counter.processFrame([{ x: 0.5, y: 0.75 }], 0);
    counter.processFrame([{ x: 0.5, y: 0.5 }], 200);
    const events = counter.processFrame([{ x: 0.5, y: 0.25 }], 400);
    expect(events).toHaveLength(1);
    expect(events[0].direction).toBe('out');
    expect(counter.getSnapshot()).toMatchObject({
      boardedCount: 0,
      alightedCount: 1,
      occupancy: 9,
    });
  });

  it('clamps occupancy to 0..overloadClamp for PBS (105) and Green Line (195)', () => {
    const pbs = createDoorwayCounter({ fleetType: 'pbs', initialOccupancy: 95 });
    pbs.applyOverride(15);
    expect(pbs.getSnapshot().occupancy).toBe(105);
    pbs.applyOverride(-200);
    expect(pbs.getSnapshot().occupancy).toBe(0);

    const gl = createDoorwayCounter({ fleetType: 'green-line', initialOccupancy: 185 });
    gl.applyOverride(25);
    expect(gl.getSnapshot().occupancy).toBe(195);
    gl.applyOverride(-500);
    expect(gl.getSnapshot().occupancy).toBe(0);
  });

  it('resets IN/OUT/occupancy on manual Reset and terminal direction reversal', () => {
    const counter = createDoorwayCounter({
      fleetType: 'pbs',
      initialOccupancy: 30,
      initialBoarded: 40,
      initialAlighted: 10,
    });

    counter.resetForTerminalReversal();
    expect(counter.getSnapshot()).toMatchObject({
      occupancy: 0,
      boardedCount: 0,
      alightedCount: 0,
    });

    counter.applyOverride(5);
    counter.applyOverride(-2);
    expect(counter.getSnapshot()).toMatchObject({
      occupancy: 3,
      boardedCount: 5,
      alightedCount: 2,
    });

    counter.reset();
    expect(counter.getSnapshot()).toMatchObject({
      occupancy: 0,
      boardedCount: 0,
      alightedCount: 0,
    });
  });
});

describe('TelemetryPacket Serialization & Publisher Throttling', () => {
  it('serializes compact JSON with zero video payload and measures exact UTF-8 bytes', () => {
    const packet = makePacket();
    const json = serializeTelemetryPacket(packet);
    const bytes = getTelemetryPacketByteSize(packet);

    expect(bytes).toBe(new TextEncoder().encode(json).length);
    expect(bytes).toBeGreaterThan(150);
    expect(bytes).toBeLessThan(420);
    expect(json).not.toContain('video');
    expect(json).not.toContain('data:image');
  });

  it('enforces 3s heartbeat and throttles burst overrides to <= 1 packet/s without losing final state', () => {
    const published: TelemetryPacket[] = [];
    const publish = vi.fn((p: TelemetryPacket) => published.push(p));
    const publisher = createTelemetryPublisher({
      publish,
      heartbeatMs: 3000,
      minBurstIntervalMs: 1000,
    });

    publisher.publishNow(makePacket({ occupancy: 10 }), 0);
    expect(publish).toHaveBeenCalledTimes(1);

    // Burst inside 1s window is queued (coalesced) rather than spamming
    publisher.publishNow(makePacket({ occupancy: 11 }), 200);
    publisher.publishNow(makePacket({ occupancy: 12 }), 500);
    expect(publish).toHaveBeenCalledTimes(1);

    // Flush once >= 1s elapsed emits the latest coalesced packet
    publisher.flush(1050);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(published[1].occupancy).toBe(12);

    // Heartbeat skipped before 3s elapsed from last publish
    publisher.publishHeartbeat(makePacket({ occupancy: 12 }), 3500);
    expect(publish).toHaveBeenCalledTimes(2);

    // Heartbeat fires at >= 3s elapsed
    publisher.publishHeartbeat(makePacket({ occupancy: 12 }), 4100);
    expect(publish).toHaveBeenCalledTimes(3);

    publisher.dispose();
  });
});

describe('SimulatedDoorway & RouteReplayTracker', () => {
  it('feeds simulated actors through DoorwayCounter and respects pause/presets', () => {
    const sim = createSimulatedDoorway({ preset: 'rush-hour', orientation: 'horizontal' });
    const counter = createDoorwayCounter({ fleetType: 'pbs', orientation: 'horizontal' });

    let t = 0;
    for (let i = 0; i < 60; i++) {
      t += 200;
      const actors = sim.step(200);
      counter.processFrame(toCentroidDetections(actors), t);
    }

    const afterRush = counter.getSnapshot();
    expect(afterRush.boardedCount).toBeGreaterThan(afterRush.alightedCount);

    sim.setPaused(true);
    const snapshotBefore = sim.getActors().map((a) => ({ id: a.id, y: a.y }));
    const afterPause = sim.step(1000).map((a) => ({ id: a.id, y: a.y }));
    expect(afterPause).toEqual(snapshotBefore);
  });

  it('reverses direction and signals terminal reset when RouteReplayTracker reaches end of corridor', () => {
    const tracker = createRouteReplayTracker({
      routeId: 'R2',
      direction: 'outbound',
      speedPreset: 'cruising',
    });

    // Advance enough time at cruising speed to pass the entire R2 corridor
    const res = tracker.advance(4 * 3_600_000);
    expect(res.reversed).toBe(true);
    expect(res.direction).toBe('inbound');
  });
});
