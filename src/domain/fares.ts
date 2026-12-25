import type { FeederLeg, FleetType } from './types';

export const FEEDER_WALK_MAX_KM = 0.8;

export function calculateBusLegFarePkr(
  fleetType: FleetType,
  distanceKm: number
): number {
  const km = Math.max(0, distanceKm);
  if (fleetType === 'pbs') {
    return km <= 15 ? 80 : 120;
  }

  // Green Line BRT distance slab fares (2025/2026)
  if (km <= 4) return 15;
  if (km <= 8) return 25;
  if (km <= 12) return 35;
  if (km <= 16) return 45;
  return 55;
}

export function calculateFeederLeg(params: {
  kind: 'origin' | 'destination';
  placeName: string;
  stopId: string;
  stopName: string;
  distanceKm: number;
}): FeederLeg {
  const km = Math.max(0, Number(params.distanceKm.toFixed(2)));
  if (km <= FEEDER_WALK_MAX_KM) {
    // Average walking pace ~4.8 km/h (~12.5 min/km)
    const durationMin = Math.max(1, Math.round(km * 12.5));
    return {
      kind: params.kind,
      placeName: params.placeName,
      stopId: params.stopId,
      stopName: params.stopName,
      distanceKm: km,
      mode: 'walk',
      durationMin,
      farePkr: 0,
    };
  }

  // Local feeder rickshaw ~20 km/h city speed
  const durationMin = Math.max(4, Math.round((km / 20) * 60));
  const farePkr = Math.max(100, Math.round((80 + km * 30) / 10) * 10);
  return {
    kind: params.kind,
    placeName: params.placeName,
    stopId: params.stopId,
    stopName: params.stopName,
    distanceKm: km,
    mode: 'rickshaw',
    durationMin,
    farePkr,
  };
}
