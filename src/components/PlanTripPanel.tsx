import { ArrowLeftRight, ArrowRight, Footprints, Navigation } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CORRIDORS, LANDMARK_MAP, STOPS } from '../domain/catalog';
import { haversineKm } from '../domain/geo';
import {
  placeCoords,
  resolvePlace,
  type ResolvedPlace,
} from '../domain/placeResolver';
import { planTrip } from '../domain/routing';
import type { FeederLeg, ThemeMode } from '../domain/types';
import { computeVerdict } from '../domain/verdict';
import { calculateFairRickshaw, fetchRoadDistanceKm } from '../services/rickshaw';
import { useApp } from '../state/AppProvider';
import { CrowdTierBadge } from './CrowdTierBadge';
import { FleetLiveryCard } from './FleetLiveryCard';
import { PlaceAutocompleteInput } from './PlaceAutocompleteInput';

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

function isCatalogPlaceId(id: string): boolean {
  return id in STOPS || id in LANDMARK_MAP;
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

  const originPlace = useMemo(
    () => originPlaceOverride ?? resolvePlace(originId),
    [originPlaceOverride, originId]
  );
  const destPlace = useMemo(
    () => destinationPlaceOverride ?? resolvePlace(destinationId),
    [destinationPlaceOverride, destinationId]
  );

  const [selectedOptionIdx, setSelectedOptionIdx] = useState<number>(0);

  useEffect(() => {
    setSelectedOptionIdx(0);
  }, [originPlace?.id, destPlace?.id]);

  const commitOriginPlace = (place: ResolvedPlace) => {
    if (isCatalogPlaceId(place.id)) {
      setOriginId(place.id);
    } else {
      setDynamicOrigin(place);
    }
  };

  const commitDestPlace = (place: ResolvedPlace) => {
    if (isCatalogPlaceId(place.id)) {
      setDestinationId(place.id);
    } else {
      setDynamicDestination(place);
    }
  };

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
  }, [
    originPlace?.id,
    originPlace?.lat,
    originPlace?.lng,
    destPlace?.id,
    destPlace?.lat,
    destPlace?.lng,
    roadDistanceFetcher,
  ]);

  const tripOptions = useMemo(() => {
    if (!originPlace || !destPlace) return [];
    return planTrip(originPlace, destPlace, buses, {
      rainBufferMin: weather.rainBufferMin,
      nowMs,
    });
  }, [originPlace, destPlace, buses, weather.rainBufferMin, nowMs]);

  const bestTrip = tripOptions[selectedOptionIdx] ?? tripOptions[0] ?? null;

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

  const sharesNearestStop =
    Boolean(originPlace && destPlace) &&
    originPlace!.id !== destPlace!.id &&
    originPlace!.nearestStopId === destPlace!.nearestStopId;

  return (
    <div className="flex flex-col gap-3" data-testid="plan-trip-panel">
      <div className="flex flex-col gap-2">
        <div className="flex items-start gap-1.5">
          <PlaceAutocompleteInput
            id="origin-input"
            label="Origin"
            selectedPlace={originPlace}
            languageMode={languageMode}
            onSelectPlace={commitOriginPlace}
            showGpsButton
          />

          <button
            type="button"
            onClick={swapEndpoints}
            aria-label="Swap origin and destination"
            className="touch-target surface-interactive mt-5 inline-flex shrink-0 items-center justify-center rounded-lg px-2.5 py-2"
          >
            <ArrowLeftRight className="size-4" aria-hidden="true" />
          </button>
        </div>

        <PlaceAutocompleteInput
          id="destination-input"
          label="Destination"
          selectedPlace={destPlace}
          languageMode={languageMode}
          onSelectPlace={commitDestPlace}
        />
      </div>

      {!bestTrip || !verdict ? (
        sharesNearestStop && originPlace && destPlace ? (
          <div
            className="surface-card flex flex-col gap-2 rounded-xl p-4 text-sm"
            data-testid="same-stop-fallback"
          >
            <p className="font-semibold">
              Direct walk or short rickshaw recommended
            </p>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Both {originPlace.name} and {destPlace.name} share nearest corridor stop{' '}
              <strong>{STOPS[originPlace.nearestStopId]?.name}</strong> — no bus transfer needed.
            </p>
            <div
              className="surface-interactive rounded-lg px-3 py-2 font-mono-tabular text-xs"
              data-testid="fair-rickshaw-breakdown"
              style={{ color: 'var(--text-secondary)' }}
            >
              {rickshaw.breakdownLine}
            </div>
          </div>
        ) : (
          <div
            className="surface-card rounded-xl p-4 text-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            Choose two distinct Karachi stops or landmarks to calculate routes and Verdicts.
          </div>
        )
      ) : (
        <div className="flex flex-col gap-2.5" aria-live="polite" data-testid="trip-result">
          {/* Dynamic Route Alternatives */}
          {tripOptions.length > 1 ? (
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="Route options"
              data-testid="trip-option-tabs"
            >
              {tripOptions.map((option, idx) => {
                const isActive = option.id === bestTrip.id;
                const chain = option.legs.map((l) => l.routeId).join(' → ');
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setSelectedOptionIdx(idx)}
                    className="touch-target rounded-lg border px-2.5 py-1.5 font-mono-tabular text-xs font-semibold transition"
                    style={{
                      backgroundColor: isActive
                        ? 'var(--fleet-green-line-badge)'
                        : 'var(--surface-interactive)',
                      borderColor: isActive
                        ? 'var(--fleet-green-line)'
                        : 'var(--border-hairline)',
                      color: isActive ? '#FFFFFF' : 'var(--text-primary)',
                    }}
                  >
                    {chain} • {option.totalDurationMin}m • Rs. {option.totalCostPkr}
                  </button>
                );
              })}
            </div>
          ) : null}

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
