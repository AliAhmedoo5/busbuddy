import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bus,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { CORRIDORS } from '../domain/catalog';
import { classifyCrowdTier } from '../domain/crowdTier';
import { getFreshnessInfo } from '../domain/arrivals';
import {
  computeFleetKpis,
  detectFleetAlerts,
  isBusStale,
} from '../domain/fleetAlerts';
import { getTelemetryPacketByteSize } from '../domain/telemetryPacket';
import type { CorridorId, TelemetryPacket } from '../domain/types';
import { CrowdTierBadge } from '../components/CrowdTierBadge';
import { KarachiMap } from '../components/KarachiMap';
import { useApp } from '../state/AppProvider';

interface PacketLogEntry {
  id: string;
  busId: string;
  routeId: CorridorId;
  byteSize: number;
  occupancy: number;
  maxCapacity: number;
  timestamp: number;
}

const MAX_PACKET_LOG_ENTRIES = 15;

function formatClockTime(timestampMs: number): string {
  const date = new Date(timestampMs);
  return date.toLocaleTimeString('en-GB', { hour12: false });
}

export function ControlRoomView() {
  const {
    buses,
    control,
    theme,
    languageMode,
    nowMs,
    highlightedCorridors,
    setHighlightedCorridors,
    setSelectedBusId,
    dispatchReliefBus,
  } = useApp();

  const [packetLog, setPacketLog] = useState<PacketLogEntry[]>(() =>
    buses.slice(0, MAX_PACKET_LOG_ENTRIES).map((p) => ({
      id: `${p.busId}-${p.timestamp}-init`,
      busId: p.busId,
      routeId: p.routeId,
      byteSize: getTelemetryPacketByteSize(p),
      occupancy: p.occupancy,
      maxCapacity: p.maxCapacity,
      timestamp: p.timestamp,
    }))
  );
  const lastSeenTimestampsRef = useRef<Map<string, number>>(
    new Map(buses.map((b) => [b.busId, b.timestamp]))
  );

  // Maintain compact ring buffer of the latest 15 telemetry packets
  useEffect(() => {
    const newEntries: PacketLogEntry[] = [];
    const seen = lastSeenTimestampsRef.current;

    for (const packet of buses) {
      const prevTs = seen.get(packet.busId);
      if (prevTs === undefined || packet.timestamp > prevTs) {
        seen.set(packet.busId, packet.timestamp);
        newEntries.push({
          id: `${packet.busId}-${packet.timestamp}`,
          busId: packet.busId,
          routeId: packet.routeId,
          byteSize: getTelemetryPacketByteSize(packet),
          occupancy: packet.occupancy,
          maxCapacity: packet.maxCapacity,
          timestamp: packet.timestamp,
        });
      }
    }

    if (newEntries.length > 0) {
      setPacketLog((prev) =>
        [...newEntries.reverse(), ...prev].slice(0, MAX_PACKET_LOG_ENTRIES)
      );
    }
  }, [buses]);

  const alerts = useMemo(
    () => detectFleetAlerts(buses, control, nowMs),
    [buses, control, nowMs]
  );

  const kpis = useMemo(
    () => computeFleetKpis(buses, alerts, nowMs),
    [buses, alerts, nowMs]
  );

  const sortedBuses = useMemo<TelemetryPacket[]>(
    () => [...buses].sort((a, b) => a.busId.localeCompare(b.busId)),
    [buses]
  );

  const handleFocusBus = (busId: string) => {
    setSelectedBusId(busId);
    const bus = buses.find((b) => b.busId === busId);
    if (bus) {
      setHighlightedCorridors([bus.routeId]);
    }
  };

  return (
    <section
      className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-4 p-3 sm:p-4 lg:p-5"
      data-testid="control-view"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-xl font-bold sm:text-2xl">
            Transit Control Room
          </h1>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Live Karachi fleet telemetry, headway exceptions, and 1-click relief bus dispatch
          </p>
        </div>

        <span
          className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--surface-card)',
            borderColor: 'var(--crowd-seats-free)',
            color: 'var(--crowd-seats-free)',
          }}
        >
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          0 B video uploaded • Live Sync
        </span>
      </div>

      {/* Global KPI Strip */}
      <div
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        data-testid="control-kpi-strip"
      >
        <div className="surface-card flex items-start justify-between rounded-xl p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Active Buses
            </p>
            <p className="font-mono-tabular mt-1 text-2xl font-bold">
              {kpis.activeBusesCount} Live
            </p>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {kpis.staleBusesCount} Stale • {kpis.totalFleetCount} Total
            </p>
          </div>
          <span
            className="rounded-lg border p-2"
            style={{
              backgroundColor: 'var(--surface-interactive)',
              borderColor: 'var(--border-hairline)',
              color: '#10B981',
            }}
            aria-hidden="true"
          >
            <Bus className="size-4" />
          </span>
        </div>

        <div className="surface-card flex items-start justify-between rounded-xl p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Total Live Riders
            </p>
            <p className="font-mono-tabular mt-1 text-2xl font-bold">
              {kpis.totalLiveRiders}
            </p>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Across tracked corridors
            </p>
          </div>
          <span
            className="rounded-lg border p-2"
            style={{
              backgroundColor: 'var(--surface-interactive)',
              borderColor: 'var(--border-hairline)',
              color: '#38BDF8',
            }}
            aria-hidden="true"
          >
            <Users className="size-4" />
          </span>
        </div>

        <div className="surface-card flex items-start justify-between rounded-xl p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Open Fleet Alerts
            </p>
            <p
              className="font-mono-tabular mt-1 text-2xl font-bold"
              style={{
                color:
                  kpis.criticalAlertsCount > 0
                    ? '#EF4444'
                    : kpis.openAlertsCount > 0
                      ? '#F59E0B'
                      : 'var(--text-primary)',
              }}
            >
              {kpis.openAlertsCount}
            </p>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {kpis.criticalAlertsCount} Critical • {kpis.bunchingAlertsCount} Bunching
            </p>
          </div>
          <span
            className="rounded-lg border p-2"
            style={{
              backgroundColor: 'var(--surface-interactive)',
              borderColor: 'var(--border-hairline)',
              color: kpis.criticalAlertsCount > 0 ? '#EF4444' : '#F59E0B',
            }}
            aria-hidden="true"
          >
            <AlertTriangle className="size-4" />
          </span>
        </div>

        <div className="surface-card flex items-start justify-between rounded-xl p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Corridor Health
            </p>
            <p
              className="font-mono-tabular mt-1 text-2xl font-bold"
              style={{ color: kpis.corridorHealthPct >= 80 ? '#10B981' : '#F59E0B' }}
            >
              {kpis.corridorHealthPct}%
            </p>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              6 Bidirectional Corridors
            </p>
          </div>
          <span
            className="rounded-lg border p-2"
            style={{
              backgroundColor: 'var(--surface-interactive)',
              borderColor: 'var(--border-hairline)',
              color: '#10B981',
            }}
            aria-hidden="true"
          >
            <CheckCircle2 className="size-4" />
          </span>
        </div>
      </div>

      {/* 70% Fleet Map / 30% Actionable Fleet Alert Inbox */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="surface-card flex flex-col overflow-hidden rounded-xl lg:col-span-8">
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <h2 className="font-display text-sm font-bold sm:text-base">
              Karachi Live Transit Corridor Map
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem] font-semibold">
              <span
                className="rounded border px-1.5 py-0.5 text-white"
                style={{
                  backgroundColor: 'var(--fleet-green-line-badge)',
                  borderColor: 'var(--fleet-green-line)',
                }}
              >
                GL Breeze
              </span>
              <span
                className="rounded border px-1.5 py-0.5 text-white"
                style={{
                  backgroundColor: 'var(--fleet-pbs-red)',
                  borderColor: 'var(--crowd-packed)',
                }}
              >
                R1–R3 PBS
              </span>
              <span
                className="rounded border px-1.5 py-0.5"
                style={{
                  backgroundColor: 'var(--surface-interactive)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                R4 / R9 Scheduled
              </span>
            </div>
          </div>
          <div className="relative h-[360px] w-full sm:h-[420px]">
            <KarachiMap
              buses={buses}
              theme={theme}
              languageMode={languageMode}
              nowMs={nowMs}
              highlightedCorridors={highlightedCorridors}
              onSelectBus={handleFocusBus}
            />
          </div>
        </div>

        <aside
          className="surface-card flex flex-col overflow-hidden rounded-xl lg:col-span-4"
          aria-label="Fleet Alerts Inbox"
        >
          <div
            className="flex items-center justify-between border-b px-4 py-2.5"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <h2 className="font-display text-sm font-bold sm:text-base">
              Fleet Alerts Inbox
            </h2>
            <span
              className="font-mono-tabular rounded-full border px-2 py-0.5 text-xs font-semibold"
              style={{
                backgroundColor:
                  alerts.length > 0 ? 'rgba(239,68,68,0.14)' : 'var(--surface-interactive)',
                borderColor: alerts.length > 0 ? '#EF4444' : 'var(--border-hairline)',
                color: alerts.length > 0 ? '#EF4444' : 'var(--text-secondary)',
              }}
            >
              {alerts.length} Active
            </span>
          </div>

          <div
            className="flex max-h-[420px] flex-1 flex-col gap-3 overflow-y-auto p-3"
            data-testid="fleet-alerts-inbox"
          >
            {alerts.length === 0 ? (
              <div
                className="surface-interactive rounded-lg p-4 text-sm"
                style={{ color: 'var(--text-secondary)' }}
              >
                All corridors are operating normally with no active Fleet Alerts.
              </div>
            ) : (
              alerts.map((alert) => {
                const isCritical = alert.severity === 'critical';
                const isWarning = alert.severity === 'warning';
                const accentColor = isCritical
                  ? '#EF4444'
                  : isWarning
                    ? '#F59E0B'
                    : '#9AA6B8';
                return (
                  <article
                    key={alert.id}
                    role={isCritical ? 'alert' : undefined}
                    data-testid={`fleet-alert-${alert.id}`}
                    className="flex flex-col gap-2 rounded-lg border p-3"
                    style={{
                      backgroundColor: isCritical
                        ? 'rgba(239,68,68,0.08)'
                        : isWarning
                          ? 'rgba(245,158,11,0.08)'
                          : 'var(--surface-interactive)',
                      borderColor: accentColor,
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className="font-mono-tabular inline-flex items-center gap-1 text-[0.6875rem] font-bold uppercase tracking-wider"
                        style={{ color: accentColor }}
                      >
                        {isCritical || isWarning ? (
                          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                        )}
                        {isCritical
                          ? 'Critical • Overcrowding'
                          : isWarning
                            ? 'Headway • Bus Bunching'
                            : 'Info • Stale Sensor'}
                      </span>
                      <span
                        className="font-mono-tabular text-[0.6875rem]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {alert.routeId}
                      </span>
                    </div>

                    <div className="text-sm font-semibold">{alert.title}</div>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {alert.description}
                    </p>
                    <p className="text-xs font-medium">{alert.recommendation}</p>

                    {alert.type === 'overcrowding' ? (
                      <button
                        type="button"
                        disabled={!alert.canDispatchRelief}
                        onClick={() => dispatchReliefBus(alert.routeId)}
                        className="touch-target mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
                        style={{
                          backgroundColor: alert.canDispatchRelief
                            ? '#D92332'
                            : 'var(--surface-interactive)',
                          borderColor: alert.canDispatchRelief
                            ? '#EF4444'
                            : 'var(--border-hairline)',
                          color: alert.canDispatchRelief
                            ? '#FFFFFF'
                            : 'var(--text-secondary)',
                        }}
                      >
                        <Bus className="size-3.5" aria-hidden="true" />
                        {alert.canDispatchRelief
                          ? 'Dispatch Relief Bus'
                          : `Relief Dispatched (${alert.reliefBusId})`}
                      </button>
                    ) : null}

                    {alert.type === 'bus-bunching' ? (
                      <div
                        className="font-mono-tabular rounded border px-2 py-1 text-xs font-semibold"
                        style={{
                          backgroundColor: 'var(--surface-card)',
                          borderColor: '#F59E0B',
                          color: '#F59E0B',
                        }}
                      >
                        Hold Trailing Bus {alert.trailingBusId}
                      </div>
                    ) : null}

                    {alert.type === 'stale-sensor' ? (
                      <div
                        className="font-mono-tabular rounded border px-2 py-1 text-xs font-semibold"
                        style={{
                          backgroundColor: 'var(--surface-card)',
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        Dimmed on Map • Stale {alert.staleSeconds}s
                      </div>
                    ) : null}
                  </article>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {/* Accessible Live Fleet Table */}
      <section className="surface-card overflow-hidden rounded-xl">
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <h2 className="font-display inline-flex items-center gap-2 text-sm font-bold sm:text-base">
            <Activity className="size-4" aria-hidden="true" />
            Live Fleet Telemetry
          </h2>
          <span
            className="font-mono-tabular text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            {sortedBuses.length} Active Units • Auto-refresh 3s
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-start text-xs sm:text-sm" data-testid="live-fleet-table">
            <caption className="sr-only">
              Live Karachi transit fleet table showing bus ID, corridor, direction, occupancy crowd tier, speed, and freshness status
            </caption>
            <thead>
              <tr
                className="border-b text-[0.6875rem] uppercase tracking-wider"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <th scope="col" className="px-4 py-2.5 text-start font-semibold">
                  Bus ID
                </th>
                <th scope="col" className="px-4 py-2.5 text-start font-semibold">
                  Corridor
                </th>
                <th scope="col" className="px-4 py-2.5 text-start font-semibold">
                  Direction
                </th>
                <th scope="col" className="px-4 py-2.5 text-start font-semibold">
                  Occupancy / Crowd Tier
                </th>
                <th scope="col" className="px-4 py-2.5 text-start font-semibold">
                  Speed (km/h)
                </th>
                <th scope="col" className="px-4 py-2.5 text-start font-semibold">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedBuses.map((bus) => {
                const corridor = CORRIDORS[bus.routeId];
                const stale = isBusStale(bus, nowMs);
                const crowdTier = classifyCrowdTier(bus.occupancy, bus.fleetType);
                const freshness = getFreshnessInfo(bus.source, bus.timestamp, nowMs);
                return (
                  <tr
                    key={bus.busId}
                    className="border-b last:border-b-0"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      opacity: stale ? 0.65 : 1,
                    }}
                  >
                    <td className="px-4 py-2.5 font-mono-tabular font-bold">
                      <button
                        type="button"
                        onClick={() => handleFocusBus(bus.busId)}
                        className="underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-amber-400"
                      >
                        {bus.busId}
                      </button>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className="rounded border px-1.5 py-0.5 font-mono-tabular text-[0.6875rem] font-bold text-white"
                        style={{
                          backgroundColor:
                            bus.fleetType === 'green-line' ? '#007A43' : '#D92332',
                          borderColor:
                            bus.fleetType === 'green-line' ? '#009B55' : '#EF4444',
                        }}
                      >
                        {corridor.shortName}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs sm:text-sm">
                      {bus.direction === 'outbound' ? 'Outbound' : 'Inbound'} →{' '}
                      {bus.destinationLabel}
                    </td>
                    <td className="px-4 py-2.5 min-w-[220px]">
                      <CrowdTierBadge
                        crowdTier={crowdTier}
                        occupancy={bus.occupancy}
                        maxCapacity={bus.maxCapacity}
                        fleetType={bus.fleetType}
                      />
                    </td>
                    <td className="px-4 py-2.5 font-mono-tabular font-semibold">
                      {stale ? '-- km/h' : `${bus.speedKmh} km/h`}
                    </td>
                    <td className="px-4 py-2.5 font-mono-tabular text-xs font-semibold">
                      <span
                        style={{
                          color: stale
                            ? '#F59E0B'
                            : freshness.isLiveVerified
                              ? '#10B981'
                              : 'var(--text-secondary)',
                        }}
                      >
                        {stale ? `Stale ${freshness.ageSeconds}s` : freshness.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Compact Telemetry Packet Stream */}
      <section
        className="surface-card overflow-hidden rounded-xl"
        data-testid="telemetry-packet-stream"
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <h2 className="font-display text-sm font-bold sm:text-base">
            Telemetry Packet Stream
          </h2>
          <span
            className="font-mono-tabular rounded border px-2 py-0.5 text-[0.6875rem] font-semibold"
            style={{
              backgroundColor: 'rgba(16,185,129,0.12)',
              borderColor: '#10B981',
              color: '#10B981',
            }}
          >
            0 B video uploaded
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-xs">
            <caption className="sr-only">
              Recent compact telemetry packet sizes showing timestamp, bus ID, measured byte size, and occupancy ratio
            </caption>
            <thead>
              <tr
                className="border-b text-[0.6875rem] uppercase tracking-wider"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <th scope="col" className="px-4 py-2 text-start font-semibold">
                  Timestamp
                </th>
                <th scope="col" className="px-4 py-2 text-start font-semibold">
                  Bus ID
                </th>
                <th scope="col" className="px-4 py-2 text-start font-semibold">
                  Size
                </th>
                <th scope="col" className="px-4 py-2 text-start font-semibold">
                  Occupancy
                </th>
              </tr>
            </thead>
            <tbody>
              {packetLog.map((entry) => {
                const pct =
                  entry.maxCapacity > 0
                    ? Math.round((entry.occupancy / entry.maxCapacity) * 100)
                    : 0;
                return (
                  <tr
                    key={entry.id}
                    className="border-b font-mono-tabular last:border-b-0"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <td className="px-4 py-2" style={{ color: 'var(--text-secondary)' }}>
                      {formatClockTime(entry.timestamp)}
                    </td>
                    <td className="px-4 py-2 font-bold">{entry.busId}</td>
                    <td className="px-4 py-2 font-semibold" style={{ color: '#10B981' }}>
                      {entry.byteSize} B
                    </td>
                    <td className="px-4 py-2">
                      {entry.occupancy}/{entry.maxCapacity} ({pct}%)
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
