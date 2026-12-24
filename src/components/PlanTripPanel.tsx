import { ArrowLeftRight, ArrowRight, Footprints, Navigation } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CORRIDORS, STOPS } from '../domain/catalog';
import { haversineKm } from '../domain/geo';
import { getAllPlaces, placeCoords, resolvePlace } from '../domain/placeResolver';
import { planTrip } from '../domain/routing';
import { computeVerdict } from '../domain/verdict';
import { calculateFairRickshaw, fetchRoadDistanceKm } from '../services/rickshaw';
import { useApp } from '../state/AppProvider';
import { CrowdTierBadge } from './CrowdTierBadge';

function verdictStyle(type: 'WAIT' | 'BORDERLINE' | 'SWITCH') {
  if (type === 'WAIT') {
    return { bg: '#064E3B', border: '#10B981', text: '#ECFDF5' };
  }
  if (type === 'BORDERLINE') {
    return { bg: '#451A03', border: '#F59E0B', text: '#FEF3C7' };
  }
  return { bg: '#450A0A', border: '#EF4444', text: '#FEE2E2' };
}

export function PlanTripPanel() {
  const {
    buses,
    originId,
    setOriginId,
    destinationId,
    setDestinationId,
    languageMode,
    weather,
    nowMs,
    roadDistanceFetcher,
    setHighlightedCorridors,
    setHighlightedStops,
  } = useApp();

  const places = useMemo(() => getAllPlaces(), []);
  const [originQuery, setOriginQuery] = useState<string>(
    () => resolvePlace(originId)?.name ?? ''
  );
  const [destQuery, setDestQuery] = useState<string>(
    () => resolvePlace(destinationId)?.name ?? ''
  );

  // Sync text inputs when scenario chips change originId/destinationId externally
  useEffect(() => {
    const resolved = resolvePlace(originId);
    if (resolved) setOriginQuery(resolved.name);
  }, [originId]);

  useEffect(() => {
    const resolved = resolvePlace(destinationId);
    if (resolved) setDestQuery(resolved.name);
  }, [destinationId]);

  const originPlace = useMemo(
    () => resolvePlace(originQuery) ?? resolvePlace(originId),
    [originQuery, originId]
  );
  const destPlace = useMemo(
    () => resolvePlace(destQuery) ?? resolvePlace(destinationId),
    [destQuery, destinationId]
  );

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
    return planTrip(originPlace.id, destPlace.id, buses, {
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
    const stops = [bestTrip.originStopId, bestTrip.destinationStopId];
    if (bestTrip.transferStopId) stops.push(bestTrip.transferStopId);
    setHighlightedStops(stops);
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
    const nextOrigin = destinationId;
    const nextDest = originId;
    setOriginId(nextOrigin);
    setDestinationId(nextDest);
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
              placeholder="Stop or landmark (EN / Urdu)"
              className="surface-interactive touch-target w-full rounded-lg px-3 py-2 text-sm"
              style={{ color: 'var(--text-primary)' }}
            />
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
            placeholder="Stop or landmark (EN / Urdu)"
            className="surface-interactive touch-target w-full rounded-lg px-3 py-2 text-sm"
            style={{ color: 'var(--text-primary)' }}
          />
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
            const colors = verdictStyle(verdict.type);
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
            <div
              className="surface-card flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
              data-testid="origin-feeder-leg"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                {bestTrip.originFeeder.mode === 'walk' ? (
                  <Footprints className="size-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Navigation className="size-3.5 text-amber-400" aria-hidden="true" />
                )}
                <span>
                  {bestTrip.originFeeder.distanceKm.toFixed(1)} km{' '}
                  {bestTrip.originFeeder.mode === 'walk' ? 'walk' : 'feeder rickshaw'} to{' '}
                  {bestTrip.originFeeder.stopName}
                </span>
              </span>
              <span className="font-mono-tabular font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {bestTrip.originFeeder.durationMin}m
                {bestTrip.originFeeder.farePkr > 0
                  ? ` • Rs. ${bestTrip.originFeeder.farePkr}`
                  : ''}
              </span>
            </div>
          ) : null}

          {/* Bus Legs */}
          {bestTrip.legs.map((leg, index) => {
            const corridor = CORRIDORS[leg.routeId];
            const headerColor =
              leg.fleetType === 'green-line'
                ? 'var(--fleet-green-line)'
                : 'var(--fleet-pbs-red)';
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

                <article
                  className="route-card-container surface-card overflow-hidden rounded-xl"
                  data-testid={`trip-leg-${leg.routeId}`}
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
                        <span className="text-xs font-semibold">{leg.routeName}</span>
                        {leg.hasPinkBus ? (
                          <span
                            className="rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold text-white"
                            style={{ backgroundColor: 'var(--fleet-pink-bus)' }}
                          >
                            Pink Bus Route
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-white/95">
                        <span>{fromStop?.name}</span>
                        <ArrowRight className="size-3" aria-hidden="true" />
                        <span>{toStop?.name}</span>
                      </p>
                    </div>
                    <span className="hardware-led font-mono-tabular rounded px-2 py-1 text-xs font-bold">
                      Rs. {leg.farePkr}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2 p-3">
                    <CrowdTierBadge
                      crowdTier={leg.crowdTier}
                      occupancy={
                        buses.find((b) => b.busId === leg.busId)?.occupancy ??
                        Math.round(leg.crowdTier.fillRatio * (leg.fleetType === 'green-line' ? 150 : 80))
                      }
                      maxCapacity={leg.fleetType === 'green-line' ? 150 : 80}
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
                  </div>
                </article>
              </div>
            );
          })}

          {/* Destination Feeder Leg */}
          {bestTrip.destinationFeeder ? (
            <div
              className="surface-card flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
              data-testid="destination-feeder-leg"
            >
              <span className="inline-flex items-center gap-1.5 font-medium">
                {bestTrip.destinationFeeder.mode === 'walk' ? (
                  <Footprints className="size-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Navigation className="size-3.5 text-amber-400" aria-hidden="true" />
                )}
                <span>
                  {bestTrip.destinationFeeder.distanceKm.toFixed(1)} km{' '}
                  {bestTrip.destinationFeeder.mode === 'walk' ? 'walk' : 'feeder rickshaw'} to{' '}
                  {bestTrip.destinationFeeder.placeName}
                </span>
              </span>
              <span className="font-mono-tabular font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {bestTrip.destinationFeeder.durationMin}m
                {bestTrip.destinationFeeder.farePkr > 0
                  ? ` • Rs. ${bestTrip.destinationFeeder.farePkr}`
                  : ''}
              </span>
            </div>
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
