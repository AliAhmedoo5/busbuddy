import type { TelemetryPacket } from './types';

const encoder = new TextEncoder();

export function serializeTelemetryPacket(packet: TelemetryPacket): string {
  const compact: TelemetryPacket = {
    busId: packet.busId,
    routeId: packet.routeId,
    routeName: packet.routeName,
    fleetType: packet.fleetType,
    direction: packet.direction,
    destinationLabel: packet.destinationLabel,
    lat: Number(packet.lat.toFixed(5)),
    lng: Number(packet.lng.toFixed(5)),
    speedKmh: Math.min(150, Math.max(0, Math.round(packet.speedKmh))),
    gpsSource: packet.gpsSource,
    boardedCount: Math.max(0, Math.round(packet.boardedCount)),
    alightedCount: Math.max(0, Math.round(packet.alightedCount)),
    occupancy: Math.max(0, Math.round(packet.occupancy)),
    seatedCapacity: packet.seatedCapacity,
    maxCapacity: packet.maxCapacity,
    countingMode: 'doorway',
    fps: Math.max(0, Math.round(packet.fps)),
    source: packet.source,
    timestamp: Math.round(packet.timestamp),
  };
  return JSON.stringify(compact);
}

export function getTelemetryPacketByteSize(packet: TelemetryPacket): number {
  return encoder.encode(serializeTelemetryPacket(packet)).length;
}

export interface TelemetryPublisherOptions {
  publish: (packet: TelemetryPacket) => void;
  heartbeatMs?: number;
  minBurstIntervalMs?: number;
}

export interface TelemetryPublisher {
  publishNow(packet: TelemetryPacket, nowMs?: number): boolean;
  publishHeartbeat(packet: TelemetryPacket, nowMs?: number): boolean;
  flush(nowMs?: number): boolean;
  clearPending(): void;
  getLastPacket(): TelemetryPacket | null;
  getLastByteSize(): number;
  getPublishedCount(): number;
  dispose(): void;
}

export function createTelemetryPublisher(
  options: TelemetryPublisherOptions
): TelemetryPublisher {
  const heartbeatMs = options.heartbeatMs ?? 3000;
  const minBurstIntervalMs = options.minBurstIntervalMs ?? 1000;

  let lastPublishedAtMs: number | null = null;
  let lastPacket: TelemetryPacket | null = null;
  let lastByteSize = 0;
  let pendingPacket: TelemetryPacket | null = null;
  let publishedCount = 0;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const clearFlushTimer = () => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  };

  const emit = (packet: TelemetryPacket, nowMs: number) => {
    clearFlushTimer();
    pendingPacket = null;
    lastPublishedAtMs = nowMs;
    lastPacket = packet;
    lastByteSize = getTelemetryPacketByteSize(packet);
    publishedCount += 1;
    options.publish(packet);
  };

  const flush = (nowMs = Date.now()): boolean => {
    if (!pendingPacket) return false;
    if (lastPublishedAtMs !== null && nowMs - lastPublishedAtMs < minBurstIntervalMs) {
      return false;
    }
    emit(pendingPacket, nowMs);
    return true;
  };

  return {
    publishNow(packet: TelemetryPacket, nowMs = Date.now()): boolean {
      if (lastPublishedAtMs === null || nowMs - lastPublishedAtMs >= minBurstIntervalMs) {
        emit(packet, nowMs);
        return true;
      }
      pendingPacket = packet;
      if (flushTimer === null) {
        const waitMs = Math.max(0, minBurstIntervalMs - (nowMs - lastPublishedAtMs));
        flushTimer = setTimeout(() => {
          flushTimer = null;
          flush(Date.now());
        }, waitMs);
      }
      return false;
    },

    publishHeartbeat(packet: TelemetryPacket, nowMs = Date.now()): boolean {
      if (lastPublishedAtMs !== null && nowMs - lastPublishedAtMs < heartbeatMs) {
        return false;
      }
      emit(packet, nowMs);
      return true;
    },

    flush,

    clearPending() {
      clearFlushTimer();
      pendingPacket = null;
    },

    getLastPacket() {
      return lastPacket;
    },

    getLastByteSize() {
      return lastByteSize;
    },

    getPublishedCount() {
      return publishedCount;
    },

    dispose() {
      clearFlushTimer();
      pendingPacket = null;
    },
  };
}
