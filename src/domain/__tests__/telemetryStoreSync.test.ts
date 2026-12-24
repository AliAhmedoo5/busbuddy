import { describe, expect, it, vi } from 'vitest';
import type { ControlState } from '../types';
import {
  createTelemetryStore,
  type BroadcastChannelLike,
} from '../../store/telemetryStore';
import type {
  FirestoreBusRecord,
  RoomFirestoreTransport,
} from '../../store/firestoreTransport';

class FakeRoomFirestoreTransport implements RoomFirestoreTransport {
  private busDocs = new Map<string, Map<string, FirestoreBusRecord>>();
  private controlDocs = new Map<string, ControlState>();
  private busSubs = new Map<string, Set<(rows: FirestoreBusRecord[]) => void>>();
  private busErrSubs = new Map<string, Set<(err: unknown) => void>>();
  private controlSubs = new Map<string, Set<(ctrl: ControlState) => void>>();
  private controlErrSubs = new Map<string, Set<(err: unknown) => void>>();

  writeBusCalls = 0;
  writeControlCalls = 0;
  resetRoomCalls = 0;

  private emitBuses(roomId: string) {
    const rows = Array.from(this.busDocs.get(roomId)?.values() ?? []);
    for (const cb of this.busSubs.get(roomId) ?? []) cb(rows);
  }

  private emitControl(roomId: string) {
    const ctrl = this.controlDocs.get(roomId);
    if (!ctrl) return;
    for (const cb of this.controlSubs.get(roomId) ?? []) {
      cb({ resetEpoch: ctrl.resetEpoch, reliefBuses: [...ctrl.reliefBuses] });
    }
  }

  triggerError(roomId: string, err: unknown) {
    for (const cb of this.busErrSubs.get(roomId) ?? []) cb(err);
    for (const cb of this.controlErrSubs.get(roomId) ?? []) cb(err);
  }

  subscribeBuses(
    roomId: string,
    onBuses: (buses: FirestoreBusRecord[]) => void,
    onError: (err: unknown) => void
  ) {
    if (!this.busSubs.has(roomId)) this.busSubs.set(roomId, new Set());
    if (!this.busErrSubs.has(roomId)) this.busErrSubs.set(roomId, new Set());
    this.busSubs.get(roomId)!.add(onBuses);
    this.busErrSubs.get(roomId)!.add(onError);
    onBuses(Array.from(this.busDocs.get(roomId)?.values() ?? []));
    return () => {
      this.busSubs.get(roomId)?.delete(onBuses);
      this.busErrSubs.get(roomId)?.delete(onError);
    };
  }

  subscribeControl(
    roomId: string,
    onControl: (control: ControlState) => void,
    onError: (err: unknown) => void
  ) {
    if (!this.controlSubs.has(roomId)) this.controlSubs.set(roomId, new Set());
    if (!this.controlErrSubs.has(roomId)) this.controlErrSubs.set(roomId, new Set());
    this.controlSubs.get(roomId)!.add(onControl);
    this.controlErrSubs.get(roomId)!.add(onError);
    const existing = this.controlDocs.get(roomId);
    if (existing) onControl(existing);
    return () => {
      this.controlSubs.get(roomId)?.delete(onControl);
      this.controlErrSubs.get(roomId)?.delete(onError);
    };
  }

  async writeBus(roomId: string, record: FirestoreBusRecord) {
    this.writeBusCalls += 1;
    if (!this.busDocs.has(roomId)) this.busDocs.set(roomId, new Map());
    this.busDocs.get(roomId)!.set(record.busId, { ...record });
    this.emitBuses(roomId);
  }

  async writeControl(roomId: string, control: ControlState) {
    this.writeControlCalls += 1;
    this.controlDocs.set(roomId, {
      resetEpoch: control.resetEpoch,
      reliefBuses: [...control.reliefBuses],
    });
    this.emitControl(roomId);
  }

  async resetRoom(
    roomId: string,
    control: ControlState,
    initialBuses: FirestoreBusRecord[],
    busIdsToDelete: string[]
  ) {
    this.resetRoomCalls += 1;
    if (!this.busDocs.has(roomId)) this.busDocs.set(roomId, new Map());
    const map = this.busDocs.get(roomId)!;
    for (const id of busIdsToDelete) map.delete(id);
    for (const b of initialBuses) map.set(b.busId, { ...b });
    this.controlDocs.set(roomId, {
      resetEpoch: control.resetEpoch,
      reliefBuses: [...control.reliefBuses],
    });
    this.emitControl(roomId);
    this.emitBuses(roomId);
  }
}

describe('Room-scoped dual-adapter TelemetryStore', () => {
  it('defaults solo sessions to local BroadcastChannel with zero Firestore writes', () => {
    const transport = new FakeRoomFirestoreTransport();
    const posted: unknown[] = [];
    const mockChannel: BroadcastChannelLike = {
      postMessage: vi.fn((msg) => posted.push(msg)),
      close: vi.fn(),
      onmessage: null,
    };

    const store = createTelemetryStore({
      firestoreTransport: transport,
      createChannel: () => mockChannel,
    });

    expect(store.mode).toBe('local');
    expect(store.roomId).toBeUndefined();
    const bus = store.getBus('R2-04')!;
    store.publishBus({ ...bus, occupancy: 55 });
    expect(transport.writeBusCalls).toBe(0);
    expect(posted.length).toBeGreaterThan(0);
    store.dispose();
  });

  it('isolates Pairing Rooms so updates in KHI-1111 never leak into KHI-2222', async () => {
    const transport = new FakeRoomFirestoreTransport();
    const roomA = createTelemetryStore({
      roomId: 'KHI-1111',
      firestoreTransport: transport,
      createChannel: () => null,
    });
    const roomB = createTelemetryStore({
      roomId: 'KHI-2222',
      firestoreTransport: transport,
      createChannel: () => null,
    });

    expect(roomA.mode).toBe('firebase');
    expect(roomB.mode).toBe('firebase');

    const r2A = roomA.getBus('R2-04')!;
    const initialOccB = roomB.getBus('R2-04')!.occupancy;
    roomA.publishBus({ ...r2A, occupancy: 79, source: 'live-sensor' });
    await Promise.resolve();

    expect(roomA.getBus('R2-04')?.occupancy).toBe(79);
    expect(roomB.getBus('R2-04')?.occupancy).toBe(initialOccB);

    roomA.dispose();
    roomB.dispose();
  });

  it('propagates phone packets and laptop Relief Bus dispatch bidirectionally without overwrite', async () => {
    const transport = new FakeRoomFirestoreTransport();
    const laptop = createTelemetryStore({
      roomId: 'KHI-4829',
      firestoreTransport: transport,
      createChannel: () => null,
    });
    const phone = createTelemetryStore({
      roomId: 'KHI-4829',
      firestoreTransport: transport,
      createChannel: () => null,
    });

    // Phone publishes live R2-04 telemetry
    const r2 = phone.getBus('R2-04')!;
    phone.publishBus({ ...r2, occupancy: 74, source: 'live-sensor', timestamp: Date.now() });
    await Promise.resolve();
    expect(laptop.getBus('R2-04')?.occupancy).toBe(74);

    // Laptop dispatches relief bus R2-RELIEF
    const relief = laptop.dispatchReliefBus('R2');
    await Promise.resolve();
    expect(relief?.busId).toBe('R2-RELIEF');
    expect(phone.getControlState().reliefBuses).toEqual(['R2-RELIEF']);
    expect(phone.getBus('R2-RELIEF')?.occupancy).toBe(0);

    // Phone's next 3s packet for R2-04 must NOT overwrite R2-RELIEF or control.reliefBuses
    phone.publishBus({ ...r2, occupancy: 76, source: 'live-sensor', timestamp: Date.now() + 3000 });
    await Promise.resolve();
    expect(laptop.getBus('R2-04')?.occupancy).toBe(76);
    expect(laptop.getBus('R2-RELIEF')?.occupancy).toBe(0);
    expect(laptop.getControlState().reliefBuses).toEqual(['R2-RELIEF']);

    laptop.dispose();
    phone.dispose();
  });

  it('propagates Reset Demo resetEpoch and ignores stale pre-reset phone packets', async () => {
    const transport = new FakeRoomFirestoreTransport();
    const laptop = createTelemetryStore({
      roomId: 'KHI-4829',
      firestoreTransport: transport,
      createChannel: () => null,
    });
    const phone = createTelemetryStore({
      roomId: 'KHI-4829',
      firestoreTransport: transport,
      createChannel: () => null,
    });

    laptop.dispatchReliefBus('R2');
    await Promise.resolve();
    expect(phone.getBus('R2-RELIEF')).toBeDefined();

    // Laptop resets room
    laptop.triggerReset();
    await Promise.resolve();
    expect(laptop.getControlState().resetEpoch).toBe(1);
    expect(phone.getControlState().resetEpoch).toBe(1);
    expect(phone.getBus('R2-RELIEF')).toBeUndefined();

    // Stale pre-reset packet with resetEpoch: 0 arrives late from network -> ignored
    const r2 = laptop.getBus('R2-04')!;
    await transport.writeBus('KHI-4829', {
      ...r2,
      occupancy: 99,
      resetEpoch: 0,
      source: 'live-sensor',
    });
    await Promise.resolve();

    expect(laptop.getBus('R2-04')?.occupancy).not.toBe(99);
    expect(phone.getBus('R2-04')?.occupancy).not.toBe(99);

    laptop.dispose();
    phone.dispose();
  });

  it('falls back seamlessly to local BroadcastChannel when Firebase keys are missing', () => {
    const posted: unknown[] = [];
    const store = createTelemetryStore({
      roomId: 'KHI-4829',
      firebaseConfig: null,
      createChannel: () => ({
        postMessage: vi.fn((msg) => posted.push(msg)),
        close: vi.fn(),
        onmessage: null,
      }),
    });

    expect(store.mode).toBe('local');
    const r2 = store.getBus('R2-04')!;
    store.publishBus({ ...r2, occupancy: 42 });
    expect(posted.length).toBeGreaterThan(0);
    store.dispose();
  });

  it('falls back cleanly to local mode when Firestore listener reports an error', () => {
    const transport = new FakeRoomFirestoreTransport();
    const channel: BroadcastChannelLike = {
      postMessage: vi.fn(),
      close: vi.fn(),
      onmessage: null,
    };

    const store = createTelemetryStore({
      roomId: 'KHI-9999',
      firestoreTransport: transport,
      createChannel: () => channel,
    });

    expect(store.mode).toBe('firebase');
    transport.triggerError('KHI-9999', new Error('permission-denied'));
    expect(store.mode).toBe('local');

    const r2 = store.getBus('R2-04')!;
    store.publishBus({ ...r2, occupancy: 33 });
    expect(channel.postMessage).toHaveBeenCalled();
    store.dispose();
  });
});
