import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { CORRIDOR_LIST, KARACHI_CENTER, STOPS } from '../domain/catalog';
import type { CorridorId, LanguageMode, TelemetryPacket, ThemeMode } from '../domain/types';
import { OfflineTransitCanvas } from './OfflineTransitCanvas';

const MAP_STYLES: Record<ThemeMode, string> = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  light: 'https://tiles.openfreemap.org/styles/positron',
};

export interface KarachiMapProps {
  buses: TelemetryPacket[];
  theme: ThemeMode;
  languageMode: LanguageMode;
  selectedStopId?: string;
  highlightedCorridors?: CorridorId[];
  highlightedStops?: string[];
  onSelectStop?: (stopId: string) => void;
  onSelectBus?: (busId: string) => void;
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
  highlightedCorridors: CorridorId[]
) {
  const hasHighlight = highlightedCorridors.length > 0;
  const corridorFeatures = CORRIDOR_LIST.map((c) => ({
    type: 'Feature' as const,
    properties: {
      id: c.id,
      color: c.color,
      width: highlightedCorridors.includes(c.id) ? 5 : 3,
      opacity: hasHighlight && !highlightedCorridors.includes(c.id) ? 0.25 : 0.85,
    },
    geometry: {
      type: 'LineString' as const,
      coordinates: c.stops.map((stopId) => [STOPS[stopId].lng, STOPS[stopId].lat]),
    },
  }));

  const existingCorridors = map.getSource('busbuddy-corridors') as
    | maplibregl.GeoJSONSource
    | undefined;
  const collection = {
    type: 'FeatureCollection' as const,
    features: corridorFeatures,
  };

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

  const stopFeatures = Object.values(STOPS).map((s) => ({
    type: 'Feature' as const,
    properties: { id: s.id, name: s.name },
    geometry: {
      type: 'Point' as const,
      coordinates: [s.lng, s.lat],
    },
  }));
  const stopsCollection = {
    type: 'FeatureCollection' as const,
    features: stopFeatures,
  };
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
        'circle-radius': 4,
        'circle-color': '#FBBF24',
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#0B0E11',
      },
    });
  }
}

export function KarachiMap({
  buses,
  theme,
  languageMode,
  selectedStopId,
  highlightedCorridors = [],
  highlightedStops = [],
  onSelectStop,
  onSelectBus,
}: KarachiMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const prevPositionsRef = useRef<Map<string, { lat: number; lng: number }>>(new Map());
  const themeRef = useRef<ThemeMode>(theme);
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

    map.on('style.load', () => {
      addCorridorLayers(map, highlightedCorridors);
    });

    map.on('click', 'busbuddy-stops-circle', (event) => {
      const stopId = event.features?.[0]?.properties?.id as string | undefined;
      if (stopId) onSelectStop?.(stopId);
    });

    map.on('error', () => {
      setUseFallback(true);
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
    map.once('style.load', () => {
      addCorridorLayers(map, highlightedCorridors);
    });
    map.setStyle(MAP_STYLES[theme]);
  }, [theme, useFallback, highlightedCorridors]);

  // Refresh corridor highlight styling when active trip changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useFallback || !map.isStyleLoaded()) return;
    addCorridorLayers(map, highlightedCorridors);
  }, [highlightedCorridors, useFallback]);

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

    for (const bus of buses) {
      seenIds.add(bus.busId);
      let marker = markersRef.current.get(bus.busId);
      if (!marker) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'font-mono-tabular rounded-md border px-1.5 py-0.5 text-[10px] font-bold text-white shadow';
        el.style.backgroundColor =
          bus.fleetType === 'green-line' ? '#007A43' : '#D92332';
        el.style.borderColor = '#FFFFFF';
        el.textContent = bus.busId;
        el.setAttribute('aria-label', `${bus.busId} ${bus.routeName} towards ${bus.destinationLabel}`);
        el.addEventListener('click', () => onSelectBus?.(bus.busId));
        marker = new maplibregl.Marker({ element: el })
          .setLngLat([bus.lng, bus.lat])
          .addTo(map);
        markersRef.current.set(bus.busId, marker);
        prevPositionsRef.current.set(bus.busId, { lat: bus.lat, lng: bus.lng });
        continue;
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
  }, [buses, useFallback, onSelectBus]);

  if (useFallback) {
    return (
      <OfflineTransitCanvas
        buses={buses}
        theme={theme}
        languageMode={languageMode}
        selectedStopId={selectedStopId}
        highlightedCorridors={highlightedCorridors}
        highlightedStops={highlightedStops}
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
