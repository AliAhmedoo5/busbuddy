import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { CORRIDOR_LIST, KARACHI_CENTER, STOPS } from '../domain/catalog';
import { isBusStale } from '../domain/fleetAlerts';
import { getBusBearingDegrees, getCorridorPolyline } from '../domain/geo';
import type { CorridorId, LanguageMode, TelemetryPacket, ThemeMode } from '../domain/types';
import { OfflineTransitCanvas } from './OfflineTransitCanvas';

const MAP_STYLES: Record<ThemeMode, string> = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  light: 'https://tiles.openfreemap.org/styles/positron',
};

export interface FeederMapPin {
  kind: 'origin' | 'destination';
  name: string;
  lat: number;
  lng: number;
  stopId: string;
}

export interface KarachiMapProps {
  buses: TelemetryPacket[];
  theme: ThemeMode;
  languageMode: LanguageMode;
  nowMs?: number;
  selectedStopId?: string;
  highlightedCorridors?: CorridorId[];
  highlightedStops?: string[];
  feederPins?: FeederMapPin[];
  onSelectStop?: (stopId: string) => void;
  onSelectBus?: (busId: string) => void;
}

export function buildCorridorFeatureCollection(highlightedCorridors: CorridorId[]) {
  const hasHighlight = highlightedCorridors.length > 0;
  return {
    type: 'FeatureCollection' as const,
    features: CORRIDOR_LIST.map((c) => ({
      type: 'Feature' as const,
      properties: {
        id: c.id,
        color: c.color,
        width: highlightedCorridors.includes(c.id) ? 5 : 3,
        opacity: hasHighlight && !highlightedCorridors.includes(c.id) ? 0.25 : 0.85,
      },
      geometry: {
        type: 'LineString' as const,
        coordinates: getCorridorPolyline(c.id, 'outbound').map((pt) => [pt.lng, pt.lat]),
      },
    })),
  };
}

function buildStopsFeatureCollection(
  selectedStopId: string | undefined,
  highlightedStops: string[],
  languageMode: LanguageMode
) {
  return {
    type: 'FeatureCollection' as const,
    features: Object.values(STOPS).map((s) => {
      const isSelected = s.id === selectedStopId;
      const isHighlighted = highlightedStops.includes(s.id);
      return {
        type: 'Feature' as const,
        properties: {
          id: s.id,
          name: s.name,
          label: languageMode === 'en-ur' ? `${s.name} (${s.urduName})` : s.name,
          isSelected,
          isHighlighted,
          radius: isSelected ? 7 : isHighlighted ? 5.5 : 3.5,
          color: isSelected ? '#FBBF24' : isHighlighted ? '#10B981' : '#F3F6FA',
          sortKey: isSelected ? 0 : isHighlighted ? 1 : 2,
        },
        geometry: {
          type: 'Point' as const,
          coordinates: [s.lng, s.lat],
        },
      };
    }),
  };
}

function buildFeederCollections(feederPins: FeederMapPin[]) {
  const lineFeatures = feederPins
    .filter((pin) => Boolean(STOPS[pin.stopId]))
    .map((pin) => {
      const stop = STOPS[pin.stopId];
      return {
        type: 'Feature' as const,
        properties: { kind: pin.kind },
        geometry: {
          type: 'LineString' as const,
          coordinates: [
            [pin.lng, pin.lat],
            [stop.lng, stop.lat],
          ],
        },
      };
    });

  const pinFeatures = feederPins.map((pin) => ({
    type: 'Feature' as const,
    properties: { kind: pin.kind, name: pin.name },
    geometry: {
      type: 'Point' as const,
      coordinates: [pin.lng, pin.lat],
    },
  }));

  return {
    lines: { type: 'FeatureCollection' as const, features: lineFeatures },
    pins: { type: 'FeatureCollection' as const, features: pinFeatures },
  };
}

function canUseWebGL(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

function addCorridorLayers(
  map: maplibregl.Map,
  highlightedCorridors: CorridorId[],
  selectedStopId: string | undefined,
  highlightedStops: string[],
  languageMode: LanguageMode,
  theme: ThemeMode,
  feederPins: FeederMapPin[]
) {
  const collection = buildCorridorFeatureCollection(highlightedCorridors);
  const existingCorridors = map.getSource('busbuddy-corridors') as
    | maplibregl.GeoJSONSource
    | undefined;

  if (existingCorridors) {
    existingCorridors.setData(collection);
  } else {
    map.addSource('busbuddy-corridors', {
      type: 'geojson',
      data: collection,
    });
    map.addLayer({
      id: 'busbuddy-corridors-line',
      type: 'line',
      source: 'busbuddy-corridors',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['get', 'width'],
        'line-opacity': ['get', 'opacity'],
      },
    });
  }

  const feeders = buildFeederCollections(feederPins);
  const existingFeederLines = map.getSource('busbuddy-feeder-lines') as
    | maplibregl.GeoJSONSource
    | undefined;
  if (existingFeederLines) {
    existingFeederLines.setData(feeders.lines);
  } else {
    map.addSource('busbuddy-feeder-lines', { type: 'geojson', data: feeders.lines });
    map.addLayer({
      id: 'busbuddy-feeder-lines-layer',
      type: 'line',
      source: 'busbuddy-feeder-lines',
      paint: {
        'line-color': '#FBBF24',
        'line-width': 2.5,
        'line-dasharray': [2, 2],
        'line-opacity': 0.9,
      },
    });
  }

  const existingFeederPins = map.getSource('busbuddy-feeder-pins') as
    | maplibregl.GeoJSONSource
    | undefined;
  if (existingFeederPins) {
    existingFeederPins.setData(feeders.pins);
  } else {
    map.addSource('busbuddy-feeder-pins', { type: 'geojson', data: feeders.pins });
    map.addLayer({
      id: 'busbuddy-feeder-pins-circle',
      type: 'circle',
      source: 'busbuddy-feeder-pins',
      paint: {
        'circle-radius': 6,
        'circle-color': [
          'case',
          ['==', ['get', 'kind'], 'origin'],
          '#38BDF8',
          '#F59E0B',
        ],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#0B0E11',
      },
    });
  }

  const stopsCollection = buildStopsFeatureCollection(
    selectedStopId,
    highlightedStops,
    languageMode
  );
  const existingStops = map.getSource('busbuddy-stops') as
    | maplibregl.GeoJSONSource
    | undefined;

  if (existingStops) {
    existingStops.setData(stopsCollection);
  } else {
    map.addSource('busbuddy-stops', { type: 'geojson', data: stopsCollection });
    map.addLayer({
      id: 'busbuddy-stops-circle',
      type: 'circle',
      source: 'busbuddy-stops',
      paint: {
        'circle-radius': ['get', 'radius'],
        'circle-color': ['get', 'color'],
        'circle-stroke-width': 1.5,
        'circle-stroke-color': theme === 'dark' ? '#0B0E11' : '#FFFFFF',
      },
    });
    map.addLayer({
      id: 'busbuddy-stops-label',
      type: 'symbol',
      source: 'busbuddy-stops',
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 10.5,
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'symbol-sort-key': ['get', 'sortKey'],
        'text-optional': true,
      },
      paint: {
        'text-color': theme === 'dark' ? '#F3F6FA' : '#0F172A',
        'text-halo-color': theme === 'dark' ? '#0B0E11' : '#FFFFFF',
        'text-halo-width': 1.5,
      },
    });
  }
}

export function KarachiMap({
  buses,
  theme,
  languageMode,
  nowMs,
  selectedStopId,
  highlightedCorridors = [],
  highlightedStops = [],
  feederPins = [],
  onSelectStop,
  onSelectBus,
}: KarachiMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const prevPositionsRef = useRef<Map<string, { lat: number; lng: number }>>(new Map());
  const themeRef = useRef<ThemeMode>(theme);
  const styleLoadedRef = useRef<boolean>(false);
  const [useFallback, setUseFallback] = useState<boolean>(() => !canUseWebGL());

  useEffect(() => {
    if (useFallback || !containerRef.current) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: MAP_STYLES[theme],
        center: [KARACHI_CENTER.lng, KARACHI_CENTER.lat],
        zoom: 11.2,
      });
    } catch {
      setUseFallback(true);
      return;
    }

    mapRef.current = map;
    themeRef.current = theme;
    styleLoadedRef.current = false;

    map.on('style.load', () => {
      styleLoadedRef.current = true;
      addCorridorLayers(
        map,
        highlightedCorridors,
        selectedStopId,
        highlightedStops,
        languageMode,
        theme,
        feederPins
      );
    });

    map.on('click', 'busbuddy-stops-circle', (event) => {
      const stopId = event.features?.[0]?.properties?.id as string | undefined;
      if (stopId) onSelectStop?.(stopId);
    });

    map.on('error', () => {
      if (!styleLoadedRef.current) {
        setUseFallback(true);
      }
    });

    return () => {
      for (const marker of markersRef.current.values()) {
        marker.remove();
      }
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, [useFallback]);

  // Switch OpenFreeMap dark <-> positron style when theme toggles
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useFallback || themeRef.current === theme) return;
    themeRef.current = theme;
    styleLoadedRef.current = false;
    map.once('style.load', () => {
      styleLoadedRef.current = true;
      addCorridorLayers(
        map,
        highlightedCorridors,
        selectedStopId,
        highlightedStops,
        languageMode,
        theme,
        feederPins
      );
    });
    map.setStyle(MAP_STYLES[theme]);
  }, [theme, useFallback, highlightedCorridors, selectedStopId, highlightedStops, languageMode, feederPins]);

  // Refresh corridor, stop highlight, label, and feeder layers when state changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useFallback || !map.isStyleLoaded()) return;
    addCorridorLayers(
      map,
      highlightedCorridors,
      selectedStopId,
      highlightedStops,
      languageMode,
      theme,
      feederPins
    );
  }, [highlightedCorridors, selectedStopId, highlightedStops, languageMode, theme, feederPins, useFallback]);

  // Smooth client-side marker interpolation between 3-second telemetry packets
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useFallback) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const seenIds = new Set<string>();
    const animTargets: Array<{
      marker: maplibregl.Marker;
      from: { lat: number; lng: number };
      to: { lat: number; lng: number };
    }> = [];

    const effectiveNow = nowMs ?? Date.now();
    for (const bus of buses) {
      seenIds.add(bus.busId);
      const stale = isBusStale(bus, effectiveNow);
      const bearing = Math.round(getBusBearingDegrees(bus));
      const ariaLabel = `${bus.busId} ${bus.routeName} towards ${bus.destinationLabel}${stale ? ' (Stale sensor)' : ''}`;
      let marker = markersRef.current.get(bus.busId);
      if (!marker) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'bg-transparent border-0 p-0 cursor-pointer';
        el.dataset.stale = stale ? 'true' : 'false';
        el.setAttribute('aria-label', ariaLabel);

        const pill = document.createElement('span');
        pill.className =
          'bus-marker-pill font-mono-tabular inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.625rem] font-bold text-white shadow';
        pill.style.backgroundColor =
          bus.fleetType === 'green-line'
            ? 'var(--fleet-green-line-badge)'
            : 'var(--fleet-pbs-red)';
        pill.style.borderColor = '#FFFFFF';
        pill.style.opacity = stale ? '0.5' : '1';

        const arrow = document.createElement('span');
        arrow.className = 'bus-marker-arrow inline-block text-[0.5625rem] leading-none';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.style.transform = `rotate(${bearing}deg)`;
        arrow.textContent = '▲';

        const label = document.createElement('span');
        label.className = 'bus-marker-label';
        label.textContent = bus.busId;

        pill.appendChild(arrow);
        pill.appendChild(label);
        el.appendChild(pill);
        el.addEventListener('click', () => onSelectBus?.(bus.busId));

        marker = new maplibregl.Marker({ element: el })
          .setLngLat([bus.lng, bus.lat])
          .addTo(map);
        markersRef.current.set(bus.busId, marker);
        prevPositionsRef.current.set(bus.busId, { lat: bus.lat, lng: bus.lng });
        continue;
      }

      const el = marker.getElement();
      el.dataset.stale = stale ? 'true' : 'false';
      el.setAttribute('aria-label', ariaLabel);
      const pill = el.querySelector<HTMLElement>('.bus-marker-pill');
      if (pill) {
        pill.style.opacity = stale ? '0.5' : '1';
      }
      const arrow = el.querySelector<HTMLElement>('.bus-marker-arrow');
      if (arrow) {
        arrow.style.transform = `rotate(${bearing}deg)`;
      }

      const prev = prevPositionsRef.current.get(bus.busId) ?? {
        lat: bus.lat,
        lng: bus.lng,
      };
      if (reduceMotion) {
        marker.setLngLat([bus.lng, bus.lat]);
      } else {
        animTargets.push({ marker, from: prev, to: { lat: bus.lat, lng: bus.lng } });
      }
      prevPositionsRef.current.set(bus.busId, { lat: bus.lat, lng: bus.lng });
    }

    for (const [id, marker] of markersRef.current.entries()) {
      if (!seenIds.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
        prevPositionsRef.current.delete(id);
      }
    }

    if (animTargets.length === 0 || reduceMotion) return;

    const start = performance.now();
    const durationMs = 900;
    let rafId = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      for (const target of animTargets) {
        const lat = target.from.lat + (target.to.lat - target.from.lat) * t;
        const lng = target.from.lng + (target.to.lng - target.from.lng) * t;
        target.marker.setLngLat([lng, lat]);
      }
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [buses, nowMs, useFallback, onSelectBus]);

  if (useFallback) {
    return (
      <OfflineTransitCanvas
        buses={buses}
        theme={theme}
        languageMode={languageMode}
        nowMs={nowMs}
        selectedStopId={selectedStopId}
        highlightedCorridors={highlightedCorridors}
        highlightedStops={highlightedStops}
        feederPins={feederPins}
        onSelectStop={onSelectStop}
        onSelectBus={onSelectBus}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className="h-full w-full"
      data-testid="maplibre-map"
      aria-label="Live Karachi transit map"
    />
  );
}
