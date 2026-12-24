import { AlertTriangle, Armchair, PersonStanding, Users } from 'lucide-react';
import type { CrowdTierInfo, FleetType } from '../domain/types';
import { VehicleSilhouette } from './VehicleSilhouette';

interface CrowdTierBadgeProps {
  crowdTier: CrowdTierInfo;
  occupancy: number;
  maxCapacity: number;
  fleetType: FleetType;
}

const SEGMENTS = 5;

function TierIcon({ id, color }: { id: CrowdTierInfo['id']; color: string }) {
  if (id === 'seats-free') {
    return <Armchair className="size-4 shrink-0" style={{ color }} aria-hidden="true" />;
  }
  if (id === 'standing-room') {
    return <PersonStanding className="size-4 shrink-0" style={{ color }} aria-hidden="true" />;
  }
  if (id === 'crowded') {
    return <Users className="size-4 shrink-0" style={{ color }} aria-hidden="true" />;
  }
  return <AlertTriangle className="size-4 shrink-0" style={{ color }} aria-hidden="true" />;
}

export function CrowdTierBadge({
  crowdTier,
  occupancy,
  maxCapacity,
  fleetType,
}: CrowdTierBadgeProps) {
  const filledSegments = Math.max(
    crowdTier.fillRatio > 0 ? 1 : 0,
    Math.round(crowdTier.fillRatio * SEGMENTS)
  );

  return (
    <div
      className="flex flex-col gap-1.5"
      data-testid={`crowd-tier-${crowdTier.id}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <VehicleSilhouette fleetType={fleetType} accentColor={crowdTier.color} />
          <TierIcon id={crowdTier.id} color={crowdTier.color} />
          <span
            className="text-xs font-semibold sm:text-sm"
            style={{ color: crowdTier.color }}
          >
            {crowdTier.displayLabel}
          </span>
        </div>
        <span
          className="font-mono-tabular text-xs font-semibold"
          style={{ color: 'var(--text-secondary)' }}
        >
          {occupancy}/{maxCapacity}
        </span>
      </div>

      <div
        className="flex gap-1"
        role="img"
        aria-label={`Occupancy ${occupancy} of ${maxCapacity}, ${crowdTier.displayLabel}`}
      >
        {Array.from({ length: SEGMENTS }, (_, idx) => (
          <span
            key={idx}
            className="h-1.5 flex-1 rounded-full"
            style={{
              backgroundColor:
                idx < filledSegments ? crowdTier.color : 'var(--border-hairline)',
            }}
          />
        ))}
      </div>
    </div>
  );
}
