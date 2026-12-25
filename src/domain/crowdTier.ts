import type { CrowdTierInfo, FleetType } from './types';
import { FLEET_SPECS } from './catalog.js';

export function classifyCrowdTier(
  occupancy: number,
  fleetType: FleetType
): CrowdTierInfo {
  const spec = FLEET_SPECS[fleetType];
  const safeOcc = Math.max(0, Math.round(occupancy));
  const seatsFreeMax = Math.floor(0.9 * spec.seatedCapacity);
  const standingMax = Math.floor(spec.seatedCapacity + 0.45 * spec.standingCapacity);
  const crowdedMax = Math.floor(0.85 * spec.maxCapacity);
  const isOverloaded = safeOcc > spec.maxCapacity;
  const overloadBy = isOverloaded ? safeOcc - spec.maxCapacity : 0;
  const fillRatio = Math.min(1, safeOcc / spec.maxCapacity);

  if (safeOcc <= seatsFreeMax) {
    return {
      id: 'seats-free',
      label: 'Seats Free',
      displayLabel: 'Seats Free',
      severity: 0,
      color: '#10B981',
      isOverloaded: false,
      overloadBy: 0,
      fillRatio,
    };
  }

  if (safeOcc <= standingMax) {
    return {
      id: 'standing-room',
      label: 'Standing Room',
      displayLabel: 'Standing Room',
      severity: 1,
      color: '#F59E0B',
      isOverloaded: false,
      overloadBy: 0,
      fillRatio,
    };
  }

  if (safeOcc <= crowdedMax) {
    return {
      id: 'crowded',
      label: 'Crowded',
      displayLabel: 'Crowded',
      severity: 2,
      color: '#F97316',
      isOverloaded: false,
      overloadBy: 0,
      fillRatio,
    };
  }

  return {
    id: 'packed-overloaded',
    label: 'Packed / Overloaded',
    displayLabel: isOverloaded ? `Overloaded (+${overloadBy})` : 'Packed / Overloaded',
    severity: 3,
    color: '#EF4444',
    isOverloaded,
    overloadBy,
    fillRatio,
  };
}

export function worstCrowdTier(tiers: CrowdTierInfo[]): CrowdTierInfo {
  if (tiers.length === 0) {
    return classifyCrowdTier(0, 'pbs');
  }
  return tiers.reduce((worst, current) =>
    current.severity > worst.severity ? current : worst
  );
}
