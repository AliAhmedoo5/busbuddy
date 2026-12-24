import { CORRIDORS, STOPS } from '../domain/catalog';
import { getArrivalsForStop } from '../domain/arrivals';
import type { DirectionFilter } from '../domain/types';
import { useApp } from '../state/AppProvider';
import { BilingualText } from './BilingualText';
import { CrowdTierBadge } from './CrowdTierBadge';
import { LedEtaBadge } from './LedEtaBadge';

const FILTER_OPTIONS: Array<{ value: DirectionFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'outbound', label: 'Outbound' },
  { value: 'inbound', label: 'Inbound' },
];

export function AtThisStopPanel() {
  const {
    buses,
    selectedStopId,
    setSelectedStopId,
    directionFilter,
    setDirectionFilter,
    languageMode,
    weather,
    nowMs,
  } = useApp();

  const stop = STOPS[selectedStopId] ?? STOPS['baloch-colony'];
  const arrivals = getArrivalsForStop(stop.id, buses, {
    directionFilter,
    rainBufferMin: weather.rainBufferMin,
    nowMs,
  });

  const sortedStops = Object.values(STOPS).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  return (
    <div className="flex flex-col gap-3" data-testid="at-this-stop-panel">
      <div className="flex flex-col gap-2">
        <label
          htmlFor="stop-selector"
          className="text-xs font-semibold uppercase tracking-wider"
          style={{ color: 'var(--text-secondary)' }}
        >
          Selected Stop
        </label>
        <select
          id="stop-selector"
          value={stop.id}
          onChange={(e) => setSelectedStopId(e.target.value)}
          className="surface-interactive touch-target w-full rounded-lg px-3 py-2 text-sm font-medium"
          style={{ color: 'var(--text-primary)' }}
        >
          {sortedStops.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {languageMode === 'en-ur' ? ` — ${s.urduName}` : ''}
            </option>
          ))}
        </select>

        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold">
            <BilingualText
              en={stop.name}
              ur={stop.urduName}
              languageMode={languageMode}
            />
          </div>
          <div
            className="flex items-center gap-1"
            role="group"
            aria-label="Direction filter"
          >
            {FILTER_OPTIONS.map((opt) => {
              const active = directionFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDirectionFilter(opt.value)}
                  aria-pressed={active}
                  className="touch-target rounded-md border px-2 py-1 text-xs font-semibold"
                  style={{
                    backgroundColor: active
                      ? 'var(--fleet-green-line-badge)'
                      : 'var(--surface-interactive)',
                    borderColor: active
                      ? 'var(--fleet-green-line)'
                      : 'var(--border-hairline)',
                    color: active ? '#FFFFFF' : 'var(--text-primary)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div
        className="flex flex-col gap-2.5"
        aria-live="polite"
        data-testid="arrivals-list"
      >
        {arrivals.length === 0 ? (
          <div
            className="surface-card rounded-xl p-4 text-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            No approaching buses match this direction filter right now.
          </div>
        ) : (
          arrivals.map((arrival) => {
            const corridor = CORRIDORS[arrival.routeId];
            const headerColor =
              arrival.fleetType === 'green-line'
                ? 'var(--fleet-green-line)'
                : 'var(--fleet-pbs-red)';

            return (
              <article
                key={arrival.id}
                className="route-card-container surface-card overflow-hidden rounded-xl"
                data-testid={`arrival-card-${arrival.routeId}`}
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
                      <span className="truncate text-sm font-semibold">
                        {arrival.routeName}
                      </span>
                      {arrival.hasPinkBus ? (
                        <span
                          className="rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold text-white"
                          style={{ backgroundColor: 'var(--fleet-pink-bus)' }}
                        >
                          Pink Bus Route
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-xs font-medium text-white/95">
                      Towards {arrival.destinationLabel}
                    </p>
                  </div>

                  <LedEtaBadge
                    text={arrival.ledText}
                    isUrgent={arrival.isAtStop || arrival.etaSeconds < 120}
                    label={`${arrival.routeName} ${arrival.ledText}`}
                  />
                </div>

                <div className="flex flex-col gap-2 p-3">
                  <CrowdTierBadge
                    crowdTier={arrival.crowdTier}
                    occupancy={arrival.occupancy}
                    maxCapacity={arrival.maxCapacity}
                    fleetType={arrival.fleetType}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs" style={{ borderColor: 'var(--border-hairline)' }}>
                    <span
                      className="font-mono-tabular font-medium"
                      style={{
                        color: arrival.isAtStop
                          ? '#F59E0B'
                          : 'var(--text-secondary)',
                      }}
                    >
                      {arrival.isAtStop
                        ? arrival.atStopLabel
                        : `${arrival.busId} • ${arrival.distanceKm.toFixed(1)} km away`}
                    </span>

                    <span
                      className="rounded border px-1.5 py-0.5 font-mono-tabular text-[0.6875rem] font-semibold"
                      style={{
                        borderColor: arrival.freshness.isLiveVerified
                          ? '#10B981'
                          : 'var(--border-hairline)',
                        color: arrival.freshness.isLiveVerified
                          ? '#10B981'
                          : 'var(--text-secondary)',
                      }}
                    >
                      {arrival.freshness.label}
                    </span>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
