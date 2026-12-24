import { CORRIDOR_LIST, STOPS } from '../domain/catalog';
import { isBusStale } from '../domain/fleetAlerts';
import { getBusBearingDegrees, getCorridorPolyline } from '../domain/geo';
import type { CorridorId, LanguageMode, TelemetryPacket, ThemeMode } from '../domain/types';
import type { FeederMapPin } from './KarachiMap';

export interface OfflineTransitCanvasProps {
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
  reason?: string;
}

const BOUNDS = {
  minLat: 24.805,
  maxLat: 25.015,
  minLng: 66.968,
  maxLng: 67.358,
};

const WIDTH = 800;
const HEIGHT = 520;
const PAD = 32;

function project(lat: number, lng: number): { x: number; y: number } {
  const xRatio = (lng - BOUNDS.minLng) / (BOUNDS.maxLng - BOUNDS.minLng);
  const yRatio = (lat - BOUNDS.minLat) / (BOUNDS.maxLat - BOUNDS.minLat);
  return {
    x: PAD + xRatio * (WIDTH - PAD * 2),
    y: HEIGHT - PAD - yRatio * (HEIGHT - PAD * 2),
  };
}

export function OfflineTransitCanvas({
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
  reason,
}: OfflineTransitCanvasProps) {
  const isDark = theme === 'dark';
  const bg = isDark ? '#0B0E11' : '#EBF0F5';
  const gridColor = isDark ? '#1A222E' : '#CBD5E1';
  const textColor = isDark ? '#F3F6FA' : '#0F172A';
  const subTextColor = isDark ? '#9AA6B8' : '#475569';

  const keyStops = [
    'surjani',
    'power-house',
    'sakhi-hasan',
    'numaish',
    'university-rd',
    'baloch-colony',
    'nursery',
    'tower',
    'indus-hospital',
    'teen-talwar',
    'khokhrapar',
  ];

  const hasHighlight = highlightedCorridors.length > 0;

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      style={{ backgroundColor: bg }}
      data-testid="offline-transit-canvas"
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-full w-full"
        role="img"
        aria-label="Karachi transit corridor map showing 6 corridors and live buses"
      >
        {/* Subtle city grid */}
        {Array.from({ length: 10 }, (_, idx) => {
          const x = PAD + ((WIDTH - PAD * 2) * idx) / 9;
          return (
            <line
              key={`v-${idx}`}
              x1={x}
              y1={0}
              x2={x}
              y2={HEIGHT}
              stroke={gridColor}
              strokeWidth={1}
              strokeDasharray="4 6"
            />
          );
        })}
        {Array.from({ length: 7 }, (_, idx) => {
          const y = PAD + ((HEIGHT - PAD * 2) * idx) / 6;
          return (
            <line
              key={`h-${idx}`}
              x1={0}
              y1={y}
              x2={WIDTH}
              y2={y}
              stroke={gridColor}
              strokeWidth={1}
              strokeDasharray="4 6"
            />
          );
        })}

        {/* Corridors */}
        {CORRIDOR_LIST.map((corridor) => {
          const pts = getCorridorPolyline(corridor.id, 'outbound')
            .map((pt) => {
              const p = project(pt.lat, pt.lng);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(' ');
          const isHighlighted = highlightedCorridors.includes(corridor.id);
          return (
            <polyline
              key={corridor.id}
              points={pts}
              fill="none"
              stroke={corridor.color}
              strokeWidth={isHighlighted ? 5.5 : 3}
              strokeOpacity={hasHighlight && !isHighlighted ? 0.25 : 0.85}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}

        {/* Feeder connectors for off-corridor origin/destination */}
        {feederPins.map((pin) => {
          const stop = STOPS[pin.stopId];
          if (!stop) return null;
          const p1 = project(pin.lat, pin.lng);
          const p2 = project(stop.lat, stop.lng);
          return (
            <g key={`feeder-${pin.kind}-${pin.name}`}>
              <line
                x1={p1.x.toFixed(1)}
                y1={p1.y.toFixed(1)}
                x2={p2.x.toFixed(1)}
                y2={p2.y.toFixed(1)}
                stroke="#FBBF24"
                strokeWidth={2}
                strokeDasharray="4 4"
              />
              <circle
                cx={p1.x.toFixed(1)}
                cy={p1.y.toFixed(1)}
                r={5.5}
                fill={pin.kind === 'origin' ? '#38BDF8' : '#F59E0B'}
                stroke={isDark ? '#0B0E11' : '#FFFFFF'}
                strokeWidth={1.5}
              />
            </g>
          );
        })}

        {/* Stop nodes */}
        {Object.values(STOPS).map((stop) => {
          const p = project(stop.lat, stop.lng);
          const isSelected = stop.id === selectedStopId;
          const isHighlighted = highlightedStops.includes(stop.id);
          const showLabel = isSelected || isHighlighted || keyStops.includes(stop.id);
          return (
            <g
              key={stop.id}
              transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`}
              className="cursor-pointer"
              onClick={() => onSelectStop?.(stop.id)}
            >
              <circle
                r={isSelected ? 7 : isHighlighted ? 5.5 : 3.5}
                fill={isSelected ? '#FBBF24' : isDark ? '#F3F6FA' : '#0F172A'}
                stroke={isDark ? '#0B0E11' : '#FFFFFF'}
                strokeWidth={1.5}
              />
              {showLabel ? (
                <text
                  x={9}
                  y={4}
                  fontSize={isSelected ? 12 : 10}
                  fontWeight={isSelected ? 700 : 500}
                  fill={isSelected ? (isDark ? '#FBBF24' : '#0F172A') : textColor}
                >
                  {stop.name}
                  {languageMode === 'en-ur' ? ` (${stop.urduName})` : ''}
                </text>
              ) : null}
            </g>
          );
        })}

        {/* Live Bus Markers */}
        {buses.map((bus) => {
          const p = project(bus.lat, bus.lng);
          const isGreen = bus.fleetType === 'green-line';
          const fill = isGreen ? '#007A43' : '#D92332';
          const stale = isBusStale(bus, nowMs ?? Date.now());
          const bearing = Math.round(getBusBearingDegrees(bus));
          return (
            <g
              key={bus.busId}
              className="bus-marker cursor-pointer"
              style={{ transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)` }}
              opacity={stale ? 0.5 : 1}
              data-stale={stale ? 'true' : 'false'}
              data-testid={`bus-marker-${bus.busId}`}
              aria-label={`${bus.busId} ${bus.routeName} towards ${bus.destinationLabel}${stale ? ' (Stale sensor)' : ''}`}
              onClick={() => onSelectBus?.(bus.busId)}
            >
              <g transform={`rotate(${bearing}) translate(0, -18)`} aria-hidden="true">
                <polygon points="0,-5 4,3 -4,3" fill={stale ? '#9AA6B8' : '#FBBF24'} />
              </g>
              <rect
                x={-30}
                y={-12}
                width={60}
                height={24}
                rx={6}
                fill={fill}
                stroke={stale ? '#9AA6B8' : '#F3F6FA'}
                strokeWidth={1.5}
              />
              <text
                x={0}
                y={4}
                textAnchor="middle"
                fontSize={10}
                fontWeight={700}
                fill="#FFFFFF"
                fontFamily="JetBrains Mono, monospace"
              >
                {bus.busId}
              </text>
            </g>
          );
        })}

        {/* Watermark city label */}
        <text
          x={WIDTH - 16}
          y={HEIGHT - 12}
          textAnchor="end"
          fontSize={10}
          fill={subTextColor}
          fontFamily="JetBrains Mono, monospace"
        >
          KARACHI CORRIDOR GRID
        </text>
      </svg>

      <div
        className="pointer-events-none absolute start-3 top-3 inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[0.6875rem] font-semibold"
        style={{
          backgroundColor: isDark ? 'rgba(10,13,16,0.88)' : 'rgba(255,255,255,0.9)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-secondary)',
        }}
      >
        <span
          className="inline-block size-2 rounded-full"
          style={{ backgroundColor: '#10B981' }}
          aria-hidden="true"
        />
        <span>{reason ?? 'Offline Transit Grid'} • {buses.length} Live Buses</span>
      </div>
    </div>
  );
}
