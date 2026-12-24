import { ArrowLeftRight, ArrowRight, Footprints, Navigation } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CORRIDORS, STOPS } from '../domain/catalog';
import { haversineKm } from '../domain/geo';
import { getAllPlaces, placeCoords, resolvePlace } from '../domain/placeResolver';
import { planTrip } from '../domain/routing';
import type { FeederLeg, ThemeMode } from '../domain/types';
import { computeVerdict } from '../domain/verdict';
import { geocodeKarachiPlace } from '../services/geocoder';
import { calculateFairRickshaw, fetchRoadDistanceKm } from '../services/rickshaw';
import { useApp } from '../state/AppProvider';
import { CrowdTierBadge } from './CrowdTierBadge';
import { FleetLiveryCard } from './FleetLiveryCard';

function verdictStyle(type: 'WAIT' | 'BORDERLINE' | 'SWITCH', theme: ThemeMode) {
  const isLight = theme === 'light';
  if (type === 'WAIT') {
    return isLight
      ? { bg: '#ECFDF5', border: '#059669', text: '#064E3B' }
      : { bg: '#064E3B', border: '#10B981', text: '#ECFDF5' };
  }
  if (type === 'BORDERLINE') {
    return isLight
      ? { bg: '#FFFBEB', border: '#D97706', text: '#78350F' }
      : { bg: '#451A03', border: '#F59E0B', text: '#FEF3C7' };
  }
  return isLight
    ? { bg: '#FEF2F2', border: '#DC2626', text: '#7F1D1D' }
    : { bg: '#450A0A', border: '#EF4444', text: '#FEE2E2' };
}

function FeederLegRow({ feeder, testId }: { feeder: FeederLeg; testId: string }) {
  const targetName =
    feeder.kind === 'origin' ? feeder.stopName : feeder.placeName;
  return (
    <div
      className="surface-card flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
      data-testid={testId}
    >
      <span className="inline-flex items-center gap-1.5 font-medium">
        {feeder.mode === 'walk' ? (
          <Footprints className="size-3.5 text-emerald-500" aria-hidden="true" />
        ) : (
          <Navigation className="size-3.5 text-amber-500" aria-hidden="true" />
        )}
        <span>
          {feeder.distanceKm.toFixed(1)} km{' '}
          {feeder.mode === 'walk' ? 'walk' : 'feeder rickshaw'} to {targetName}
        </span>
      </span>
      <span
        className="font-mono-tabular font-semibold"
        style={{ color: 'var(--text-secondary)' }}
      >
        {feeder.durationMin}m
        {feeder.farePkr > 0 ? ` • Rs. ${feeder.farePkr}` : ''}
      </span>
    </div>
  );
}

export function PlanTripPanel() {
  const {
    buses,
    theme,
    originId,
    setOriginId,
    destinationId,
    setDestinationId,
    originPlaceOverride,
    destinationPlaceOverride,
    setDynamicOrigin,
    setDynamicDestination,
    languageMode,
    weather,
    nowMs,
    roadDistanceFetcher,
    setHighlightedCorridors,
    setHighlightedStops,
  } = useApp();

  const places = useMemo(() => getAllPlaces(), []);
  const [originQuery, setOriginQuery] = useState<string>(
    () => originPlaceOverride?.name ?? resolvePlace(originId)?.name ?? ''
  );
  const [destQuery, setDestQuery] = useState<string>(
    () => destinationPlaceOverride?.name ?? resolvePlace(destinationId)?.name ?? ''
  );

  // Sync text inputs when scenario chips or voice chat change endpoints externally
  useEffect(() => {
    const resolved = originPlaceOverride ?? resolvePlace(originId);
    if (resolved) setOriginQuery(resolved.name);
  }, [originId, originPlaceOverride]);

  useEffect(() => {
    const resolved = destinationPlaceOverride ?? resolvePlace(destinationId);
    if (resolved) setDestQuery(resolved.name);
  }, [destinationId, destinationPlaceOverride]);

  const originPlace = useMemo(
    () => originPlaceOverride ?? resolvePlace(originQuery) ?? resolvePlace(originId),
    [originPlaceOverride, originQuery, originId]
  );
  const destPlace = useMemo(
    () => destinationPlaceOverride ?? resolvePlace(destQuery) ?? resolvePlace(destinationId),
    [destinationPlaceOverride, destQuery, destinationId]
  );

  // Debounced Nominatim geocoding for arbitrary Karachi addresses typed by the user
  useEffect(() => {
    const trimmed = originQuery.trim();
    if (trimmed.length < 3 || originPlaceOverride || resolvePlace(trimmed)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      geocodeKarachiPlace(trimmed)
        .then((hit) => {
          if (!cancelled && hit) setDynamicOrigin(hit);
        })
        .catch(() => {});
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [originQuery, originPlaceOverride, setDynamicOrigin]);

  useEffect(() => {
    const trimmed = destQuery.trim();
    if (trimmed.length < 3 || destinationPlaceOverride || resolvePlace(trimmed)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      geocodeKarachiPlace(trimmed)
        .then((hit) => {
          if (!cancelled && hit) setDynamicDestination(hit);
        })
        .catch(() => {});
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [destQuery, destinationPlaceOverride, setDynamicDestination]);

  const [roadDist, setRoadDist] = useState<{
    distanceKm: number;
    source: 'osrm' | 'haversine-fallback';
  }>({ distanceKm: 0, source: 'haversine-fallback' });

  useEffect(() => {
    if (!originPlace || !destPlace) return;
    const o = placeCoords(originPlace);
    const d = placeCoords(destPlace);
    const immediateFallback = Number((haversineKm(o, d) * 1.3).toFixed(2));
    setRoadDist({ distanceKm: immediateFallback, source: 'haversine-fallback' });

    const fetcher =
      roadDistanceFetcher ??
      ((from, to) => fetchRoadDistanceKm(from, to, { timeoutMs: 2500 }));

    let cancelled = false;
    fetcher(o, d)
      .then((result) => {
        if (!cancelled) setRoadDist(result);
      })
      .catch(() => {
        // Keep immediate fallback
      });
    return () => {
      cancelled = true;
    };
  }, [originPlace?.id, destPlace?.id, roadDistanceFetcher]);

  const tripOptions = useMemo(() => {
    if (!originPlace || !destPlace) return [];
    return planTrip(originPlace, destPlace, buses, {
      rainBufferMin: weather.rainBufferMin,
      nowMs,
    });
  }, [originPlace, destPlace, buses, weather.rainBufferMin, nowMs]);

  const bestTrip = tripOptions[0] ?? null;

  useEffect(() => {
    if (!bestTrip) {
      setHighlightedCorridors([]);
      return;
    }
    setHighlightedCorridors(bestTrip.legs.map((leg) => leg.routeId));
    const stopSet = new Set<string>();
    for (const leg of bestTrip.legs) {
      const corridorStops = CORRIDORS[leg.routeId]?.stops ?? [];
      const fromIdx = corridorStops.indexOf(leg.fromStopId);
      const toIdx = corridorStops.indexOf(leg.toStopId);
      if (fromIdx !== -1 && toIdx !== -1) {
        const start = Math.min(fromIdx, toIdx);
        const end = Math.max(fromIdx, toIdx);
        for (let i = start; i <= end; i++) {
          stopSet.add(corridorStops[i]);
        }
      } else {
        stopSet.add(leg.fromStopId);
        stopSet.add(leg.toStopId);
      }
    }
    if (bestTrip.transferStopId) stopSet.add(bestTrip.transferStopId);
    setHighlightedStops([...stopSet]);
  }, [bestTrip, setHighlightedCorridors, setHighlightedStops]);

  const rickshaw = useMemo(() => {
    return calculateFairRickshaw({
      distanceKm: roadDist.distanceKm || 1,
      source: roadDist.source,
      nowMs,
      isRaining: weather.rainBufferMin > 0,
    });
  }, [roadDist, nowMs, weather.rainBufferMin]);

  const verdict = bestTrip ? computeVerdict(bestTrip, rickshaw) : null;

  const swapEndpoints = () => {
    const prevOriginOverride = originPlaceOverride;
    const prevDestOverride = destinationPlaceOverride;
    const nextOriginId = destinationId;
    const nextDestId = originId;
    if (prevDestOverride) {
      setDynamicOrigin(prevDestOverride);
    } else {
      setOriginId(nextOriginId);
    }
    if (prevOriginOverride) {
      setDynamicDestination(prevOriginOverride);
    } else {
      setDestinationId(nextDestId);
    }
  };

  return (
    <div className="flex flex-col gap-3" data-testid="plan-trip-panel">
      <div className="flex flex-col gap-2">
        <div className="flex items-end gap-1.5">
          <div className="flex flex-1 flex-col gap-1">
            <label
              htmlFor="origin-input"
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-secondary)' }}
            >
              Origin
            </label>
            <input
              id="origin-input"
              list="busbuddy-places-list"
              value={originQuery}
              onChange={(e) => {
                const val = e.target.value;
                setOriginQuery(val);
                const match = resolvePlace(val);
                if (match) setOriginId(match.id);
              }}
              placeholder="Stop or any Karachi area (EN / Urdu)"
              className="surface-interactive touch-target w-full rounded-lg px-3 py-2 text-sm"
              style={{ color: 'var(--text-primary)' }}
            />
            {originPlace && originPlace.kind === 'landmark' ? (
              <span
                className="font-mono-tabular text-[0.6875rem]"
                style={{ color: 'var(--text-secondary)' }}
              >
                Nearest stop: {STOPS[originPlace.nearestStopId]?.name} (
                {originPlace.feederDistanceKm.toFixed(1)} km)
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={swapEndpoints}
            aria-label="Swap origin and destination"
            className="touch-target surface-interactive mb-0.5 inline-flex items-center justify-center rounded-lg px-2.5 py-2"
          >
            <ArrowLeftRight className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor="destination-input"
            className="text-xs font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            Destination
          </label>
          <input
            id="destination-input"
            list="busbuddy-places-list"
            value={destQuery}
            onChange={(e) => {
              const val = e.target.value;
              setDestQuery(val);
              const match = resolvePlace(val);
              if (match) setDestinationId(match.id);
            }}
            placeholder="Stop or any Karachi area (EN / Urdu)"
            className="surface-interactive touch-target w-full rounded-lg px-3 py-2 text-sm"
            style={{ color: 'var(--text-primary)' }}
          />
          {destPlace && destPlace.kind === 'landmark' ? (
            <span
              className="font-mono-tabular text-[0.6875rem]"
              style={{ color: 'var(--text-secondary)' }}
            >
              Nearest stop: {STOPS[destPlace.nearestStopId]?.name} (
              {destPlace.feederDistanceKm.toFixed(1)} km)
            </span>
          ) : null}
        </div>

        <datalist id="busbuddy-places-list">
          {places.map((p) => (
            <option key={p.id} value={p.name}>
              {languageMode === 'en-ur' ? `${p.name} — ${p.urduName}` : p.name}
            </option>
          ))}
        </datalist>
      </div>

      {!bestTrip || !verdict ? (
        <div
          className="surface-card rounded-xl p-4 text-sm"
          style={{ color: 'var(--text-secondary)' }}
        >
          Choose two distinct Karachi stops or landmarks to calculate routes and Verdicts.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5" aria-live="polite" data-testid="trip-result">
          {/* Verdict Banner */}
          {(() => {
            const colors = verdictStyle(verdict.type, theme);
            return (
              <div
                className="rounded-xl border p-3"
                style={{
                  backgroundColor: colors.bg,
                  borderColor: colors.border,
                  color: colors.text,
                }}
                data-testid={`verdict-banner-${verdict.type}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-display text-sm font-bold sm:text-base">
                    {verdict.headline}
                  </span>
                  <span className="font-mono-tabular text-xs font-semibold">
                    {bestTrip.totalDurationMin} min • Rs. {bestTrip.totalCostPkr}
                  </span>
                </div>
                <p className="mt-1 text-xs opacity-90">{verdict.detail}</p>
              </div>
            );
          })()}

          {/* 1-line Fair Rickshaw Breakdown */}
          <div
            className="surface-interactive rounded-lg px-3 py-2 font-mono-tabular text-xs"
            data-testid="fair-rickshaw-breakdown"
            style={{ color: 'var(--text-secondary)' }}
          >
            {rickshaw.breakdownLine}
          </div>

          {/* Origin Feeder Leg */}
          {bestTrip.originFeeder ? (
            <FeederLegRow feeder={bestTrip.originFeeder} testId="origin-feeder-leg" />
          ) : null}

          {/* Bus Legs */}
          {bestTrip.legs.map((leg, index) => {
            const fromStop = STOPS[leg.fromStopId];
            const toStop = STOPS[leg.toStopId];

            return (
              <div key={`${leg.routeId}-${index}`} className="flex flex-col gap-2">
                {index === 1 && bestTrip.transferStopId ? (
                  <div
                    className="font-mono-tabular rounded-md border border-dashed px-2.5 py-1 text-center text-[0.6875rem] font-semibold"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Transfer at {STOPS[bestTrip.transferStopId]?.name} •{' '}
                    {bestTrip.transferTimeMin} min
                  </div>
                ) : null}

                <FleetLiveryCard
                  routeId={leg.routeId}
                  routeName={leg.routeName}
                  fleetType={leg.fleetType}
                  hasPinkBus={leg.hasPinkBus}
                  testId={`trip-leg-${leg.routeId}`}
                  subtitle={
                    <span className="inline-flex items-center gap-1">
                      <span>{fromStop?.name}</span>
                      <ArrowRight className="size-3" aria-hidden="true" />
                      <span>{toStop?.name}</span>
                    </span>
                  }
                  trailing={
                    <span className="hardware-led font-mono-tabular rounded px-2 py-1 text-xs font-bold">
                      Rs. {leg.farePkr}
                    </span>
                  }
                >
                  <CrowdTierBadge
                    crowdTier={leg.crowdTier}
                    occupancy={leg.occupancy}
                    maxCapacity={leg.maxCapacity}
                    fleetType={leg.fleetType}
                  />
                  <div
                    className="font-mono-tabular flex flex-wrap items-center justify-between gap-2 text-xs"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>
                      Wait {leg.waitMin}m • Ride {leg.rideMin}m ({leg.distanceKm.toFixed(1)} km)
                    </span>
                    <span>{leg.freshness.label}</span>
                  </div>
                </FleetLiveryCard>
              </div>
            );
          })}

          {/* Destination Feeder Leg */}
          {bestTrip.destinationFeeder ? (
            <FeederLegRow
              feeder={bestTrip.destinationFeeder}
              testId="destination-feeder-leg"
            />
          ) : null}

          <div
            className="surface-interactive flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            <span>Worst-Leg Crowd Risk</span>
            <span style={{ color: bestTrip.worstCrowdTier.color }}>
              {bestTrip.worstCrowdTier.displayLabel}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
