import { render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { CORRIDOR_LIST, CORRIDORS, STOPS } from '../catalog';
import {
  distanceBetweenStopsOnCorridorKm,
  getCorridorPolyline,
  haversineKm,
  polylineLengthKm,
  projectOntoPolyline,
  stopDistanceFromStartKm,
} from '../geo';
import { buildCorridorFeatureCollection } from '../../components/KarachiMap';
import { OfflineTransitCanvas } from '../../components/OfflineTransitCanvas';

describe('Road-following corridor polylines', () => {
  it('provides dense road-following vertices with max segment <= 1.0 km for every corridor', () => {
    for (const corridor of CORRIDOR_LIST) {
      const polyline = getCorridorPolyline(corridor.id, 'outbound');
      expect(
        polyline.length,
        `${corridor.id} should have >= ${corridor.stops.length * 4} vertices`
      ).toBeGreaterThanOrEqual(corridor.stops.length * 4);

      let maxSegKm = 0;
      for (let i = 1; i < polyline.length; i++) {
        const segKm = haversineKm(polyline[i - 1], polyline[i]);
        if (segKm > maxSegKm) maxSegKm = segKm;
      }
      expect(
        maxSegKm,
        `${corridor.id} max segment (${maxSegKm.toFixed(3)} km) should be <= 1.0 km`
      ).toBeLessThanOrEqual(1.0);
    }
  });

  it('keeps every corridor stop within 50 m of its polyline and matches cumulative road distance', () => {
    for (const corridor of CORRIDOR_LIST) {
      const polyline = getCorridorPolyline(corridor.id, 'outbound');
      const totalLenKm = polylineLengthKm(polyline);

      let prevStopDist = -1;
      for (const stopId of corridor.stops) {
        const stop = STOPS[stopId];
        const projection = projectOntoPolyline(stop, polyline);
        expect(
          projection.distanceToLineKm,
          `${corridor.id} stop ${stopId} should lie within 0.05 km of polyline`
        ).toBeLessThanOrEqual(0.05);

        const stopDist = stopDistanceFromStartKm(corridor.id, 'outbound', stopId);
        expect(stopDist).not.toBeNull();
        expect(stopDist!).toBeGreaterThan(prevStopDist);
        prevStopDist = stopDist!;
      }

      const terminalDist = stopDistanceFromStartKm(
        corridor.id,
        'outbound',
        corridor.stops[corridor.stops.length - 1]
      );
      expect(Math.abs((terminalDist ?? 0) - totalLenKm)).toBeLessThanOrEqual(0.05);

      const fullSpanDist = distanceBetweenStopsOnCorridorKm(
        corridor.id,
        corridor.stops[0],
        corridor.stops[corridor.stops.length - 1]
      );
      expect(Math.abs((fullSpanDist ?? 0) - totalLenKm)).toBeLessThanOrEqual(0.05);
    }
  });

  it('builds MapLibre GeoJSON LineStrings from getCorridorPolyline', () => {
    const collection = buildCorridorFeatureCollection([]);
    expect(collection.features).toHaveLength(CORRIDOR_LIST.length);

    for (const feature of collection.features) {
      const id = feature.properties.id;
      const corridor = CORRIDORS[id];
      const expected = getCorridorPolyline(id, 'outbound');
      expect(feature.geometry.coordinates.length).toBeGreaterThanOrEqual(
        corridor.stops.length * 4
      );
      expect(feature.geometry.coordinates).toEqual(
        expected.map((pt) => [pt.lng, pt.lat])
      );
    }
  });

  it('renders OfflineTransitCanvas corridor polylines with road-following vertices', () => {
    const { container } = render(
      createElement(OfflineTransitCanvas, {
        buses: [],
        theme: 'dark',
        languageMode: 'en',
      })
    );

    const polylines = Array.from(container.querySelectorAll('polyline'));
    expect(polylines).toHaveLength(CORRIDOR_LIST.length);

    polylines.forEach((el, idx) => {
      const corridor = CORRIDOR_LIST[idx];
      const rawPoints = el.getAttribute('points') ?? '';
      const count = rawPoints.trim().split(/\s+/).filter(Boolean).length;
      expect(
        count,
        `${corridor.id} SVG polyline should have >= ${corridor.stops.length * 4} vertices`
      ).toBeGreaterThanOrEqual(corridor.stops.length * 4);
    });
  });
});
