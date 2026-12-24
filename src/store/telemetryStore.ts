import { CORRIDORS, FLEET_SPECS, STOPS } from '../domain/catalog';
import type {
  ControlState,
  CorridorId,
  StoreSnapshot,
  TelemetryPacket,
  TelemetryStore,
} from '../domain/types';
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

function defaultCreateChannel(name: string): BroadcastChannelLike | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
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
  const channel = channelFactory(options.channelName ?? 'busbuddy-local');

  const notify = () => {
    const snapshot: StoreSnapshot = {
      buses: Array.from(buses.values()),
      control: { ...control, reliefBuses: [...control.reliefBuses] },
    };
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  if (channel) {
    channel.onmessage = (event: MessageEvent<unknown>) => {
      const msg = event.data as LocalStoreMessage | null;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'bus' && msg.packet) {
        buses.set(msg.packet.busId, msg.packet);
        notify();
      } else if (msg.type === 'control' && msg.control) {
        control = {
          resetEpoch: msg.control.resetEpoch,
          reliefBuses: [...msg.control.reliefBuses],
        };
        notify();
      } else if (msg.type === 'reset' && msg.control && Array.isArray(msg.buses)) {
        buses.clear();
        for (const p of msg.buses) {
          buses.set(p.busId, p);
        }
        control = {
          resetEpoch: msg.control.resetEpoch,
          reliefBuses: [...msg.control.reliefBuses],
        };
        notify();
      }
    };
  }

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
      channel?.postMessage({ type: 'bus', packet } satisfies LocalStoreMessage);
      notify();
    },
    dispatchReliefBus(routeId: CorridorId, nowMs = Date.now()) {
      const reliefId = `${routeId}-RELIEF`;
      if (control.reliefBuses.includes(reliefId) || buses.has(reliefId)) {
        return null;
      }
      const corridor = CORRIDORS[routeId];
      const spec = FLEET_SPECS[corridor.fleetType];
      const startStop = STOPS[corridor.stops[0]];
      const packet: TelemetryPacket = {
        busId: reliefId,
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
      control = {
        ...control,
        reliefBuses: [...control.reliefBuses, reliefId],
      };
      buses.set(reliefId, packet);
      channel?.postMessage({ type: 'control', control } satisfies LocalStoreMessage);
      channel?.postMessage({ type: 'bus', packet } satisfies LocalStoreMessage);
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
      channel?.postMessage({
        type: 'reset',
        control,
        buses: initial,
      } satisfies LocalStoreMessage);
      notify();
    },
    subscribe(listener: (snapshot: StoreSnapshot) => void) {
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
    },
  };
}
