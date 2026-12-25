import type { ReactNode } from 'react';
import { CORRIDORS } from '../domain/catalog';
import type { CorridorId, FleetType } from '../domain/types';

interface FleetLiveryCardProps {
  routeId: CorridorId;
  routeName: string;
  fleetType: FleetType;
  hasPinkBus: boolean;
  subtitle: ReactNode;
  trailing: ReactNode;
  children: ReactNode;
  testId?: string;
}

export function FleetLiveryCard({
  routeId,
  routeName,
  fleetType,
  hasPinkBus,
  subtitle,
  trailing,
  children,
  testId,
}: FleetLiveryCardProps) {
  const corridor = CORRIDORS[routeId];
  const headerColor =
    fleetType === 'green-line'
      ? 'var(--fleet-green-line)'
      : 'var(--fleet-pbs-red)';

  return (
    <article
      className="route-card-container surface-card overflow-hidden rounded-xl"
      data-testid={testId}
    >
      <div
        className="flex items-center justify-between gap-2 px-3 py-2 text-white"
        style={{ backgroundColor: headerColor }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono-tabular text-sm font-bold">
              {corridor.shortName}
            </span>
            <span className="truncate text-sm font-semibold">{routeName}</span>
            {hasPinkBus ? (
              <span
                className="rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold text-white"
                style={{ backgroundColor: 'var(--fleet-pink-bus)' }}
              >
                Pink Bus Route
              </span>
            ) : null}
          </div>
          <div className="truncate text-xs font-medium text-white/95">
            {subtitle}
          </div>
        </div>
        {trailing}
      </div>
      <div className="flex flex-col gap-2 p-3">{children}</div>
    </article>
  );
}
