import { CORRIDORS, FLEET_SPECS, STOPS } from '../domain/catalog';
import type {
  ControlState,
  CorridorId,
  StoreSnapshot,
  TelemetryPacket,
  TelemetryStore,
} from '../domain/types';
import {
  sanitizeRoomId,
  type FirebaseWebConfig,
} from './firebaseConfig';
import {
  createFirebaseRoomTransport,
  type FirestoreBusRecord,
  type RoomFirestoreTransport,
} from './firestoreTransport';
import { createInitialFleetPackets } from './fleetReplay';

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  close(): void;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
}

type LocalStoreMessage =
  | { type: 'bus'; packet: TelemetryPacket }
  | { type: 'control'; control: ControlState }
  | { type: 'reset'; control: ControlState; buses: TelemetryPacket[] };

export interface LocalTelemetryStoreOptions {
  seedInitialFleet?: boolean;
  channelName?: string;
  createChannel?: (name: string) => BroadcastChannelLike | null;
  nowMs?: number;
}

export interface FirestoreRoomStoreOptions {
  roomId: string;
  transport: RoomFirestoreTransport;
  seedInitialFleet?: boolean;
  channelName?: string;
  createChannel?: (name: string) => BroadcastChannelLike | null;
  nowMs?: number;
}

export interface UnifiedTelemetryStoreOptions extends LocalTelemetryStoreOptions {
  roomId?: string | null;
  firebaseConfig?: FirebaseWebConfig | null;
  firestoreTransport?: RoomFirestoreTransport;
}

function defaultCreateChannel(name: string): BroadcastChannelLike | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}

function createReliefPacket(routeId: CorridorId, nowMs: number): TelemetryPacket {
  const corridor = CORRIDORS[routeId];
  const spec = FLEET_SPECS[corridor.fleetType];
  const startStop = STOPS[corridor.stops[0]];
  return {
    busId: `${routeId}-RELIEF`,
    routeId,
    routeName: corridor.name,
    fleetType: corridor.fleetType,
    direction: 'outbound',
    destinationLabel: corridor.outboundTerminal,
    lat: startStop.lat,
    lng: startStop.lng,
    speedKmh: 30,
    gpsSource: 'route-replay',
    boardedCount: 0,
    alightedCount: 0,
    occupancy: 0,
    seatedCapacity: spec.seatedCapacity,
    maxCapacity: spec.maxCapacity,
    countingMode: 'doorway',
    fps: 15,
    source: 'demo-replay',
    timestamp: nowMs,
  };
}

function stripResetEpoch(record: FirestoreBusRecord): TelemetryPacket {
  const { resetEpoch: _ignored, ...packet } = record;
  return packet;
}

function wireLocalChannel(
  channel: BroadcastChannelLike | null,
  buses: Map<string, TelemetryPacket>,
  setControl: (next: ControlState) => void,
  notify: () => void
) {
  if (!channel) return;
  channel.onmessage = (event: MessageEvent<unknown>) => {
    const msg = event.data as LocalStoreMessage | null;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'bus' && msg.packet) {
      buses.set(msg.packet.busId, msg.packet);
      notify();
    } else if (msg.type === 'control' && msg.control) {
      setControl({
        resetEpoch: msg.control.resetEpoch,
        reliefBuses: [...msg.control.reliefBuses],
      });
      notify();
    } else if (msg.type === 'reset' && msg.control && Array.isArray(msg.buses)) {
      buses.clear();
      for (const p of msg.buses) {
        buses.set(p.busId, p);
      }
      setControl({
        resetEpoch: msg.control.resetEpoch,
        reliefBuses: [...msg.control.reliefBuses],
      });
      notify();
    }
  };
}

export function createLocalTelemetryStore(
  options: LocalTelemetryStoreOptions = {}
): TelemetryStore {
  const buses = new Map<string, TelemetryPacket>();
  let control: ControlState = { resetEpoch: 0, reliefBuses: [] };
  const listeners = new Set<(snapshot: StoreSnapshot) => void>();

  if (options.seedInitialFleet !== false) {
    for (const packet of createInitialFleetPackets(options.nowMs ?? Date.now())) {
      buses.set(packet.busId, packet);
    }
  }

  const channelFactory = options.createChannel ?? defaultCreateChannel;
  const channelName = options.channelName ?? 'busbuddy-local';
  let channel: BroadcastChannelLike | null = null;

  const notify = () => {
    const snapshot: StoreSnapshot = {
      buses: Array.from(buses.values()),
      control: { ...control, reliefBuses: [...control.reliefBuses] },
    };
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const ensureChannel = () => {
    if (channel !== null) return;
    channel = channelFactory(channelName);
    wireLocalChannel(
      channel,
      buses,
      (next) => {
        control = next;
      },
      notify
    );
  };

  const safePost = (msg: LocalStoreMessage) => {
    if (!channel) return;
    try {
      channel.postMessage(msg);
    } catch {
      // Ignore postMessage on closed channel
    }
  };

  ensureChannel();

  return {
    mode: 'local',
    getBuses() {
      return Array.from(buses.values());
    },
    getBus(busId: string) {
      return buses.get(busId);
    },
    getControlState() {
      return { ...control, reliefBuses: [...control.reliefBuses] };
    },
    publishBus(packet: TelemetryPacket) {
      buses.set(packet.busId, packet);
      safePost({ type: 'bus', packet });
      notify();
    },
    dispatchReliefBus(routeId: CorridorId, nowMs = Date.now()) {
      const reliefId = `${routeId}-RELIEF`;
      if (control.reliefBuses.includes(reliefId) || buses.has(reliefId)) {
        return null;
      }
      const packet = createReliefPacket(routeId, nowMs);
      control = {
        ...control,
        reliefBuses: [...control.reliefBuses, reliefId],
      };
      buses.set(reliefId, packet);
      safePost({ type: 'control', control });
      safePost({ type: 'bus', packet });
      notify();
      return packet;
    },
    triggerReset(nowMs = Date.now()) {
      const initial = createInitialFleetPackets(nowMs);
      buses.clear();
      for (const packet of initial) {
        buses.set(packet.busId, packet);
      }
      control = {
        resetEpoch: control.resetEpoch + 1,
        reliefBuses: [],
      };
      safePost({
        type: 'reset',
        control,
        buses: initial,
      });
      notify();
    },
    subscribe(listener: (snapshot: StoreSnapshot) => void) {
      ensureChannel();
      listeners.add(listener);
      listener({
        buses: Array.from(buses.values()),
        control: { ...control, reliefBuses: [...control.reliefBuses] },
      });
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      listeners.clear();
      channel?.close();
      channel = null;
    },
  };
}

export function createFirestoreRoomTelemetryStore(
  options: FirestoreRoomStoreOptions
): TelemetryStore {
  const { roomId, transport } = options;
  const buses = new Map<string, TelemetryPacket>();
  let control: ControlState = { resetEpoch: 0, reliefBuses: [] };
  const listeners = new Set<(snapshot: StoreSnapshot) => void>();
  const channelFactory = options.createChannel ?? defaultCreateChannel;
  const channelName = options.channelName ?? 'busbuddy-local';
  let localChannel: BroadcastChannelLike | null = null;
  let unsubBuses: (() => void) | null = null;
  let unsubControl: (() => void) | null = null;
  let disposed = false;

  if (options.seedInitialFleet !== false) {
    for (const packet of createInitialFleetPackets(options.nowMs ?? Date.now())) {
      buses.set(packet.busId, packet);
    }
  }

  const notify = () => {
    const snapshot: StoreSnapshot = {
      buses: Array.from(buses.values()),
      control: { ...control, reliefBuses: [...control.reliefBuses] },
    };
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const pruneOrphanReliefBuses = (activeReliefIds: string[]) => {
    const allowed = new Set(activeReliefIds);
    for (const busId of Array.from(buses.keys())) {
      if (busId.endsWith('-RELIEF') && !allowed.has(busId)) {
        buses.delete(busId);
      }
    }
  };

  const safePostLocal = (msg: LocalStoreMessage) => {
    if (!localChannel) return;
    try {
      localChannel.postMessage(msg);
    } catch {
      // Ignore postMessage on closed channel
    }
  };

  const store: TelemetryStore = {
    mode: 'firebase',
    roomId,
    getBuses() {
      return Array.from(buses.values());
    },
    getBus(busId: string) {
      return buses.get(busId);
    },
    getControlState() {
      return { ...control, reliefBuses: [...control.reliefBuses] };
    },
    publishBus(packet: TelemetryPacket) {
      buses.set(packet.busId, packet);
      if (store.mode === 'firebase') {
        const record: FirestoreBusRecord = {
          ...packet,
          resetEpoch: control.resetEpoch,
        };
        transport.writeBus(roomId, record).catch(() => {
          fallbackToLocal();
          safePostLocal({ type: 'bus', packet });
        });
      } else {
        safePostLocal({ type: 'bus', packet });
      }
      notify();
    },
    dispatchReliefBus(routeId: CorridorId, nowMs = Date.now()) {
      const reliefId = `${routeId}-RELIEF`;
      if (control.reliefBuses.includes(reliefId) || buses.has(reliefId)) {
        return null;
      }
      const packet = createReliefPacket(routeId, nowMs);
      const nextControl: ControlState = {
        ...control,
        reliefBuses: [...control.reliefBuses, reliefId],
      };
      control = nextControl;
      buses.set(reliefId, packet);

      if (store.mode === 'firebase') {
        transport.writeControl(roomId, nextControl).catch(() => {
          fallbackToLocal();
          safePostLocal({
            type: 'control',
            control: nextControl,
          });
        });
        transport
          .writeBus(roomId, { ...packet, resetEpoch: nextControl.resetEpoch })
          .catch(() => {
            fallbackToLocal();
            safePostLocal({ type: 'bus', packet });
          });
      } else {
        safePostLocal({
          type: 'control',
          control: nextControl,
        });
        safePostLocal({ type: 'bus', packet });
      }
      notify();
      return packet;
    },
    triggerReset(nowMs = Date.now()) {
      const initial = createInitialFleetPackets(nowMs);
      const initialIds = new Set(initial.map((p) => p.busId));
      const busIdsToDelete = Array.from(buses.keys()).filter(
        (id) => !initialIds.has(id)
      );
      buses.clear();
      for (const packet of initial) {
        buses.set(packet.busId, packet);
      }
      const nextControl: ControlState = {
        resetEpoch: control.resetEpoch + 1,
        reliefBuses: [],
      };
      control = nextControl;

      if (store.mode === 'firebase') {
        const records: FirestoreBusRecord[] = initial.map((p) => ({
          ...p,
          resetEpoch: nextControl.resetEpoch,
        }));
        transport
          .resetRoom(roomId, nextControl, records, busIdsToDelete)
          .catch(() => {
            fallbackToLocal();
            safePostLocal({
              type: 'reset',
              control: nextControl,
              buses: initial,
            });
          });
      } else {
        safePostLocal({
          type: 'reset',
          control: nextControl,
          buses: initial,
        });
      }
      notify();
    },
    subscribe(listener: (snapshot: StoreSnapshot) => void) {
      if (disposed) {
        connectSubscriptions();
      }
      listeners.add(listener);
      listener({
        buses: Array.from(buses.values()),
        control: { ...control, reliefBuses: [...control.reliefBuses] },
      });
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      disposed = true;
      unsubBuses?.();
      unsubBuses = null;
      unsubControl?.();
      unsubControl = null;
      localChannel?.close();
      localChannel = null;
      listeners.clear();
    },
  };

  function fallbackToLocal() {
    if (disposed || store.mode === 'local') return;
    store.mode = 'local';
    unsubBuses?.();
    unsubBuses = null;
    unsubControl?.();
    unsubControl = null;
    localChannel = channelFactory(channelName);
    wireLocalChannel(
      localChannel,
      buses,
      (next) => {
        control = next;
      },
      notify
    );
    notify();
  }

  function connectSubscriptions() {
    disposed = false;
    if (store.mode === 'local') {
      if (!localChannel) {
        localChannel = channelFactory(channelName);
        wireLocalChannel(
          localChannel,
          buses,
          (next) => {
            control = next;
          },
          notify
        );
      }
      return;
    }

    if (unsubBuses || unsubControl) return;
    try {
      unsubBuses = transport.subscribeBuses(
        roomId,
        (records) => {
          if (disposed || store.mode !== 'firebase') return;
          for (const rec of records) {
            const recEpoch = typeof rec.resetEpoch === 'number' ? rec.resetEpoch : 0;
            if (recEpoch < control.resetEpoch) {
              continue;
            }
            if (
              rec.busId.endsWith('-RELIEF') &&
              !control.reliefBuses.includes(rec.busId)
            ) {
              // Allow relief buses arriving slightly before control doc sync
              control = {
                ...control,
                reliefBuses: [...control.reliefBuses, rec.busId],
              };
            }
            buses.set(rec.busId, stripResetEpoch(rec));
          }
          notify();
        },
        () => {
          fallbackToLocal();
        }
      );

      unsubControl = transport.subscribeControl(
        roomId,
        (remote) => {
          if (disposed || store.mode !== 'firebase') return;
          if (remote.resetEpoch > control.resetEpoch) {
            control = {
              resetEpoch: remote.resetEpoch,
              reliefBuses: [...remote.reliefBuses],
            };
            pruneOrphanReliefBuses(control.reliefBuses);
            notify();
            return;
          }
          if (remote.resetEpoch === control.resetEpoch) {
            const merged = Array.from(
              new Set([...control.reliefBuses, ...remote.reliefBuses])
            );
            if (merged.length !== control.reliefBuses.length) {
              control = {
                resetEpoch: control.resetEpoch,
                reliefBuses: merged,
              };
              notify();
            }
          }
        },
        () => {
          fallbackToLocal();
        }
      );
    } catch {
      fallbackToLocal();
    }
  }

  connectSubscriptions();

  return store;
}

export function createTelemetryStore(
  options: UnifiedTelemetryStoreOptions = {}
): TelemetryStore {
  const cleanRoomId = sanitizeRoomId(options.roomId);
  if (cleanRoomId && options.firestoreTransport) {
    return createFirestoreRoomTelemetryStore({
      roomId: cleanRoomId,
      transport: options.firestoreTransport,
      seedInitialFleet: options.seedInitialFleet,
      channelName: options.channelName,
      createChannel: options.createChannel,
      nowMs: options.nowMs,
    });
  }

  if (cleanRoomId && options.firebaseConfig) {
    try {
      const transport = createFirebaseRoomTransport(options.firebaseConfig);
      return createFirestoreRoomTelemetryStore({
        roomId: cleanRoomId,
        transport,
        seedInitialFleet: options.seedInitialFleet,
        channelName: options.channelName,
        createChannel: options.createChannel,
        nowMs: options.nowMs,
      });
    } catch {
      // Fall through cleanly to local BroadcastChannel adapter
    }
  }

  return createLocalTelemetryStore({
    seedInitialFleet: options.seedInitialFleet,
    channelName: options.channelName,
    createChannel: options.createChannel,
    nowMs: options.nowMs,
  });
}
