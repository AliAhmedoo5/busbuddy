import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Camera,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { CORRIDORS, CORRIDOR_LIST, FLEET_SPECS } from '../domain/catalog';
import { classifyCrowdTier } from '../domain/crowdTier';
import {
  createDoorwayCounter,
  type TripwireOrientation,
} from '../domain/doorwayCounter';
import {
  createRouteReplayTracker,
  type SpeedPreset,
} from '../domain/routeReplayTracker';
import {
  createSimulatedDoorway,
  toCentroidDetections,
  type SimActor,
  type SimFlowPreset,
} from '../domain/simulatedDoorway';
import {
  createTelemetryPublisher,
  getTelemetryPacketByteSize,
  serializeTelemetryPacket,
} from '../domain/telemetryPacket';
import type { CorridorId, Direction, TelemetryPacket } from '../domain/types';
import { CrowdTierBadge } from '../components/CrowdTierBadge';
import {
  SensorCctvHud,
  type CameraInputMode,
} from '../components/SensorCctvHud';
import { useApp } from '../state/AppProvider';

export interface EdgeSensorViewProps {
  embedded?: boolean;
  initialBusId?: string;
}

function readQueryDefaults(): {
  busId?: string;
  routeId?: CorridorId;
  direction?: Direction;
} {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const rawRoute = params.get('route');
  const routeId =
    rawRoute && rawRoute in CORRIDORS ? (rawRoute as CorridorId) : undefined;
  const rawDir = params.get('dir');
  const direction =
    rawDir === 'outbound' || rawDir === 'inbound' ? rawDir : undefined;
  const busId = params.get('bus') ?? undefined;
  return { busId, routeId, direction };
}

function defaultBusIdForRoute(routeId: CorridorId): string {
  const map: Record<CorridorId, string> = {
    GL: 'GL-02',
    R1: 'R1-07',
    R2: 'R2-04',
    R3: 'R3-03',
    R4: 'R4-01',
    R9: 'R9-02',
  };
  return map[routeId];
}

export function EdgeSensorView({
  embedded = false,
  initialBusId,
}: EdgeSensorViewProps) {
  const { store, control } = useApp();

  const queryDefaults = useMemo(() => readQueryDefaults(), []);
  const startBus = useMemo(() => {
    const candidateId = initialBusId ?? queryDefaults.busId ?? 'R2-04';
    return store.getBus(candidateId) ?? store.getBuses()[0];
  }, [initialBusId, queryDefaults.busId, store]);

  const [routeId, setRouteId] = useState<CorridorId>(
    queryDefaults.routeId ?? startBus?.routeId ?? 'R2'
  );
  const [busId, setBusId] = useState<string>(
    initialBusId ?? queryDefaults.busId ?? startBus?.busId ?? 'R2-04'
  );
  const [direction, setDirection] = useState<Direction>(
    queryDefaults.direction ?? startBus?.direction ?? 'outbound'
  );
  const [cameraMode, setCameraMode] = useState<CameraInputMode>('simulated');
  const [simPreset, setSimPreset] = useState<SimFlowPreset>('normal');
  const [simPaused, setSimPaused] = useState<boolean>(false);
  const [speedPreset, setSpeedPreset] = useState<SpeedPreset>('cruising');
  const [orientation, setOrientation] = useState<TripwireOrientation>('horizontal');
  const [swapInOut, setSwapInOut] = useState<boolean>(false);
  const [fps, setFps] = useState<number>(30);

  const counterRef = useRef(
    createDoorwayCounter({
      fleetType: CORRIDORS[routeId].fleetType,
      orientation: 'horizontal',
      swapInOut: false,
      initialOccupancy: startBus?.occupancy ?? 0,
      initialBoarded: startBus?.boardedCount ?? 0,
      initialAlighted: startBus?.alightedCount ?? 0,
    })
  );

  const simRef = useRef(
    createSimulatedDoorway({ preset: 'normal', orientation: 'horizontal' })
  );

  const replayRef = useRef(
    createRouteReplayTracker({
      routeId,
      direction,
      initialPos: startBus ? { lat: startBus.lat, lng: startBus.lng } : undefined,
      speedPreset: 'cruising',
    })
  );

  const publisherRef = useRef(
    createTelemetryPublisher({
      publish: (packet) => store.publishBus(packet),
      heartbeatMs: 3000,
      minBurstIntervalMs: 1000,
    })
  );

  const [counterSnap, setCounterSnap] = useState(() => counterRef.current.getSnapshot());
  const [replayState, setReplayState] = useState(() => replayRef.current.getState());
  const [simActors, setSimActors] = useState<SimActor[]>([]);
  const [lastPublishedAt, setLastPublishedAt] = useState<number | null>(null);
  const lastResetEpochRef = useRef(control.resetEpoch);

  const buildPacket = useCallback(
    (nowMs = Date.now()): TelemetryPacket => {
      const corridor = CORRIDORS[routeId];
      const spec = FLEET_SPECS[corridor.fleetType];
      const snap = counterRef.current.getSnapshot();
      const rep = replayRef.current.getState();

      return {
        busId,
        routeId,
        routeName: corridor.name,
        fleetType: corridor.fleetType,
        direction: rep.direction,
        destinationLabel: rep.destinationLabel,
        lat: rep.lat,
        lng: rep.lng,
        speedKmh: rep.speedKmh,
        gpsSource: 'route-replay',
        boardedCount: snap.boardedCount,
        alightedCount: snap.alightedCount,
        occupancy: snap.occupancy,
        seatedCapacity: spec.seatedCapacity,
        maxCapacity: spec.maxCapacity,
        countingMode: 'doorway',
        fps,
        source: 'live-sensor',
        timestamp: nowMs,
      };
    },
    [busId, fps, routeId]
  );

  const syncUiFromRefs = useCallback(() => {
    setCounterSnap(counterRef.current.getSnapshot());
    setReplayState(replayRef.current.getState());
  }, []);

  const currentPacket = useMemo(() => buildPacket(Date.now()), [buildPacket, counterSnap, replayState]);
  const packetJson = useMemo(() => serializeTelemetryPacket(currentPacket), [currentPacket]);
  const packetBytes = useMemo(() => getTelemetryPacketByteSize(currentPacket), [currentPacket]);

  // Dispose publisher timers on unmount
  useEffect(() => {
    const pub = publisherRef.current;
    return () => {
      pub.dispose();
    };
  }, []);

  // Honor global Reset Demo from TopNavBar
  useEffect(() => {
    if (control.resetEpoch === lastResetEpochRef.current) return;
    lastResetEpochRef.current = control.resetEpoch;
    const freshBus = store.getBus(busId);
    if (freshBus) {
      counterRef.current.syncFromBus(freshBus);
      replayRef.current.setIdentity(freshBus.routeId, freshBus.direction, {
        lat: freshBus.lat,
        lng: freshBus.lng,
      });
    } else {
      counterRef.current.reset();
    }
    simRef.current.reset();
    setSimActors([]);
    syncUiFromRefs();
  }, [busId, control.resetEpoch, store, syncUiFromRefs]);

  // Simulated doorway animation loop (fed through real DoorwayCounter)
  useEffect(() => {
    if (cameraMode !== 'simulated') return;

    let frameCount = 0;
    let lastFpsSample = Date.now();
    const interval = setInterval(() => {
      const now = Date.now();
      const actors = simRef.current.step(100);
      setSimActors(actors);
      const events = counterRef.current.processFrame(toCentroidDetections(actors), now);
      if (events.length > 0) {
        setCounterSnap(counterRef.current.getSnapshot());
        const packet = buildPacket(now);
        const sent = publisherRef.current.publishNow(packet, now);
        if (sent) setLastPublishedAt(now);
      }
      frameCount += 1;
      if (now - lastFpsSample >= 1000) {
        setFps(Math.min(30, Math.max(8, Math.round((frameCount * 1000) / (now - lastFpsSample)))));
        frameCount = 0;
        lastFpsSample = now;
      }
    }, 100);

    return () => clearInterval(interval);
  }, [buildPacket, cameraMode]);

  // 3s telemetry heartbeat & route replay advancement
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      const step = replayRef.current.advance(3000);
      if (step.reversed) {
        counterRef.current.resetForTerminalReversal();
        setDirection(step.direction);
      }
      setReplayState(step);
      setCounterSnap(counterRef.current.getSnapshot());

      const packet = buildPacket(now);
      const sent = publisherRef.current.publishHeartbeat(packet, now);
      if (sent) setLastPublishedAt(now);
    }, 3000);

    return () => clearInterval(timer);
  }, [buildPacket]);

  const handleRouteChange = (nextRoute: CorridorId) => {
    const nextBusId = defaultBusIdForRoute(nextRoute);
    const existing = store.getBus(nextBusId);
    const nextDir: Direction = existing?.direction ?? 'outbound';
    setRouteId(nextRoute);
    setBusId(nextBusId);
    setDirection(nextDir);

    if (existing) {
      counterRef.current.syncFromBus(existing);
      replayRef.current.setIdentity(nextRoute, nextDir, {
        lat: existing.lat,
        lng: existing.lng,
      });
    } else {
      counterRef.current.setFleetType(CORRIDORS[nextRoute].fleetType);
      counterRef.current.reset();
      replayRef.current.setIdentity(nextRoute, nextDir);
    }
    syncUiFromRefs();
  };

  const handleDirectionChange = (nextDir: Direction) => {
    if (nextDir === direction) return;
    setDirection(nextDir);
    counterRef.current.resetForTerminalReversal();
    replayRef.current.setIdentity(routeId, nextDir);
    syncUiFromRefs();
    const now = Date.now();
    const sent = publisherRef.current.publishNow(buildPacket(now), now);
    if (sent) setLastPublishedAt(now);
  };

  const handleSpeedPreset = (preset: SpeedPreset) => {
    setSpeedPreset(preset);
    replayRef.current.setSpeedPreset(preset);
    setReplayState(replayRef.current.getState());
    const now = Date.now();
    const sent = publisherRef.current.publishNow(buildPacket(now), now);
    if (sent) setLastPublishedAt(now);
  };

  const handleToggleOrientation = () => {
    const next: TripwireOrientation =
      orientation === 'horizontal' ? 'vertical' : 'horizontal';
    setOrientation(next);
    counterRef.current.setOrientation(next);
    simRef.current.setOrientation(next);
    setSimActors([]);
  };

  const handleSwapInOut = () => {
    const next = !swapInOut;
    setSwapInOut(next);
    counterRef.current.setSwapInOut(next);
  };

  const handleSimPreset = (preset: SimFlowPreset) => {
    setSimPreset(preset);
    simRef.current.setPreset(preset);
  };

  const handleTogglePause = () => {
    const next = !simPaused;
    setSimPaused(next);
    simRef.current.setPaused(next);
  };

  const handleResetSim = () => {
    simRef.current.reset();
    setSimActors([]);
  };

  const handleStageOverride = (delta: number | 'reset') => {
    if (delta === 'reset') {
      counterRef.current.reset();
    } else {
      counterRef.current.applyOverride(delta);
    }
    setCounterSnap(counterRef.current.getSnapshot());
    const now = Date.now();
    const sent = publisherRef.current.publishNow(buildPacket(now), now);
    if (sent) setLastPublishedAt(now);
  };

  const corridor = CORRIDORS[routeId];
  const crowdTier = classifyCrowdTier(counterSnap.occupancy, corridor.fleetType);
  const speedLabel =
    replayState.speedKmh === 0
      ? '0 km/h (At Rest)'
      : `${replayState.speedKmh} km/h`;

  const HeadingTag = embedded ? 'h2' : 'h1';

  return (
    <section
      className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-3 p-3 sm:p-4"
      data-testid="sensor-view"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <HeadingTag className="font-display text-xl font-bold sm:text-2xl">
            Edge Sensor Studio
          </HeadingTag>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            On-device overhead doorway crossing counter • Zero video leaves this browser
          </p>
        </div>

        <span
          className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--surface-card)',
            borderColor: 'var(--crowd-seats-free)',
            color: 'var(--crowd-seats-free)',
          }}
        >
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          0 B Video Uploaded
        </span>
      </div>

      {/* Bus Identity Selector Row */}
      <div className="surface-card grid grid-cols-1 gap-2 rounded-xl p-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs font-semibold">
          <span style={{ color: 'var(--text-secondary)' }}>Corridor</span>
          <select
            value={routeId}
            onChange={(e) => handleRouteChange(e.target.value as CorridorId)}
            aria-label="Corridor"
            className="touch-target surface-interactive rounded-lg px-2.5 py-1.5 text-sm font-semibold"
          >
            {CORRIDOR_LIST.map((c) => (
              <option key={c.id} value={c.id}>
                {c.shortName} — {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold">
          <span style={{ color: 'var(--text-secondary)' }}>Bus ID</span>
          <input
            type="text"
            value={busId}
            onChange={(e) => setBusId(e.target.value.trim() || defaultBusIdForRoute(routeId))}
            aria-label="Bus ID"
            className="font-mono-tabular touch-target surface-interactive rounded-lg px-2.5 py-1.5 text-sm font-semibold"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold">
          <span style={{ color: 'var(--text-secondary)' }}>Direction</span>
          <select
            value={direction}
            onChange={(e) => handleDirectionChange(e.target.value as Direction)}
            aria-label="Direction"
            className="touch-target surface-interactive rounded-lg px-2.5 py-1.5 text-sm font-semibold"
          >
            <option value="outbound">
              Outbound → {corridor.outboundTerminal}
            </option>
            <option value="inbound">
              Inbound → {corridor.inboundTerminal}
            </option>
          </select>
        </label>
      </div>

      {/* Always-Dark CCTV HUD */}
      <SensorCctvHud
        busId={busId}
        nearestStopName={replayState.nearestStopName}
        destinationLabel={replayState.destinationLabel}
        boardedCount={counterSnap.boardedCount}
        alightedCount={counterSnap.alightedCount}
        occupancy={counterSnap.occupancy}
        maxCapacity={counterSnap.maxCapacity}
        fps={fps}
        speedLabel={speedLabel}
        orientation={orientation}
        swapInOut={swapInOut}
        cameraMode={cameraMode}
        actors={simActors}
      />

      {/* Live Occupancy & Crowd Tier Bar */}
      <div className="surface-card flex flex-col gap-2 rounded-xl p-3">
        <CrowdTierBadge
          crowdTier={crowdTier}
          fleetType={corridor.fleetType}
          occupancy={counterSnap.occupancy}
          maxCapacity={counterSnap.maxCapacity}
        />
        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {counterSnap.seatedCapacity} seated • max overload clamp {counterSnap.overloadClamp}
        </span>
      </div>

      {/* Camera Input Mode Tabs */}
      <div className="surface-card flex flex-col gap-2.5 rounded-xl p-3">
        <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Camera source">
          <button
            type="button"
            role="tab"
            aria-selected={cameraMode === 'simulated'}
            onClick={() => setCameraMode('simulated')}
            className="touch-target rounded-lg border px-2 py-2 text-xs font-semibold sm:text-sm"
            style={{
              backgroundColor:
                cameraMode === 'simulated'
                  ? 'var(--fleet-green-line-badge)'
                  : 'var(--surface-interactive)',
              borderColor:
                cameraMode === 'simulated'
                  ? 'var(--fleet-green-line)'
                  : 'var(--border-hairline)',
              color: cameraMode === 'simulated' ? '#FFFFFF' : 'var(--text-primary)',
            }}
          >
            Simulated Doorway
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={cameraMode === 'webcam'}
            onClick={() => setCameraMode('webcam')}
            className="touch-target inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-semibold sm:text-sm"
            style={{
              backgroundColor:
                cameraMode === 'webcam'
                  ? 'var(--fleet-green-line-badge)'
                  : 'var(--surface-interactive)',
              borderColor:
                cameraMode === 'webcam'
                  ? 'var(--fleet-green-line)'
                  : 'var(--border-hairline)',
              color: cameraMode === 'webcam' ? '#FFFFFF' : 'var(--text-primary)',
            }}
          >
            <Camera className="size-3.5" aria-hidden="true" />
            My Webcam
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={cameraMode === 'upload'}
            onClick={() => setCameraMode('upload')}
            className="touch-target inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-semibold sm:text-sm"
            style={{
              backgroundColor:
                cameraMode === 'upload'
                  ? 'var(--fleet-green-line-badge)'
                  : 'var(--surface-interactive)',
              borderColor:
                cameraMode === 'upload'
                  ? 'var(--fleet-green-line)'
                  : 'var(--border-hairline)',
              color: cameraMode === 'upload' ? '#FFFFFF' : 'var(--text-primary)',
            }}
          >
            <Upload className="size-3.5" aria-hidden="true" />
            Upload Media
          </button>
        </div>

        {/* Simulated Doorway Controls */}
        {cameraMode === 'simulated' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" aria-label="Simulation flow presets">
              {(['normal', 'rush-hour', 'alighting'] as SimFlowPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleSimPreset(preset)}
                  aria-pressed={simPreset === preset}
                  className="touch-target rounded-md border px-2.5 py-1 text-xs font-semibold capitalize"
                  style={{
                    backgroundColor:
                      simPreset === preset
                        ? 'var(--grab-bar-yellow)'
                        : 'var(--surface-interactive)',
                    borderColor:
                      simPreset === preset
                        ? 'var(--grab-bar-yellow)'
                        : 'var(--border-hairline)',
                    color: simPreset === preset ? '#0B0E11' : 'var(--text-primary)',
                  }}
                >
                  {preset === 'rush-hour' ? 'Rush Hour' : preset}
                </button>
              ))}
            </div>

            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={handleTogglePause}
                className="touch-target surface-interactive inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold"
              >
                {simPaused ? (
                  <>
                    <Play className="size-3.5" aria-hidden="true" /> Resume
                  </>
                ) : (
                  <>
                    <Pause className="size-3.5" aria-hidden="true" /> Pause
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleResetSim}
                className="touch-target surface-interactive inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" /> Reset Sim
              </button>
            </div>
          </div>
        )}

        {/* Tripwire Controls */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleToggleOrientation}
            className="touch-target surface-interactive inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold sm:text-sm"
          >
            <ArrowLeftRight className="size-3.5" aria-hidden="true" />
            Flip H ↔ V ({orientation === 'horizontal' ? 'H' : 'V'})
          </button>
          <button
            type="button"
            onClick={handleSwapInOut}
            aria-pressed={swapInOut}
            className="touch-target surface-interactive inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold sm:text-sm"
          >
            Swap IN/OUT {swapInOut ? '(Swapped)' : ''}
          </button>
        </div>
      </div>

      {/* Live Route Replay Speed Controls */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-2 rounded-xl p-3">
        <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          Route Replay Speed
        </span>
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'cruising', label: 'Cruising' },
            { id: 'traffic-jam', label: 'Traffic Jam' },
            { id: 'stopped', label: 'Stopped' },
          ] as Array<{ id: SpeedPreset; label: string }>).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSpeedPreset(opt.id)}
              aria-pressed={speedPreset === opt.id}
              className="touch-target rounded-md border px-2.5 py-1.5 text-xs font-semibold"
              style={{
                backgroundColor:
                  speedPreset === opt.id
                    ? 'var(--tripwire-blue)'
                    : 'var(--surface-interactive)',
                borderColor:
                  speedPreset === opt.id
                    ? 'var(--tripwire-blue)'
                    : 'var(--border-hairline)',
                color: speedPreset === opt.id ? '#0B0E11' : 'var(--text-primary)',
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 44x44px Stage Override Pad */}
      <div className="surface-card flex flex-col gap-2 rounded-xl p-3">
        <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
          Stage Overrides (Instant Publish)
        </span>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => handleStageOverride(1)}
            className="stage-override-btn surface-interactive font-mono-tabular rounded-lg text-sm font-bold"
          >
            +1
          </button>
          <button
            type="button"
            onClick={() => handleStageOverride(-1)}
            className="stage-override-btn surface-interactive font-mono-tabular rounded-lg text-sm font-bold"
          >
            -1
          </button>
          <button
            type="button"
            onClick={() => handleStageOverride(5)}
            className="stage-override-btn surface-interactive font-mono-tabular rounded-lg text-sm font-bold"
          >
            +5
          </button>
          <button
            type="button"
            onClick={() => handleStageOverride(-5)}
            className="stage-override-btn surface-interactive font-mono-tabular rounded-lg text-sm font-bold"
          >
            -5
          </button>
          <button
            type="button"
            onClick={() => handleStageOverride(15)}
            className="stage-override-btn rounded-lg border text-sm font-bold"
            style={{
              backgroundColor: 'var(--grab-bar-yellow)',
              borderColor: 'var(--grab-bar-yellow)',
              color: '#0B0E11',
            }}
          >
            Rush Hour +15
          </button>
          <button
            type="button"
            onClick={() => handleStageOverride('reset')}
            className="stage-override-btn rounded-lg border text-sm font-bold"
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.14)',
              borderColor: '#EF4444',
              color: '#EF4444',
            }}
          >
            Reset
          </button>
        </div>
      </div>

      {/* Privacy & Compact Telemetry Packet Footer */}
      <footer
        className="surface-card flex flex-col gap-2 rounded-xl p-3"
        data-testid="sensor-telemetry-footer"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono-tabular font-semibold" style={{ color: 'var(--crowd-seats-free)' }}>
            {packetBytes} B Telemetry Packet • 0 B video uploaded
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>
            {lastPublishedAt
              ? `Published ${Math.max(0, Math.round((Date.now() - lastPublishedAt) / 1000))}s ago`
              : 'Ready to publish'}
          </span>
        </div>
        <pre
          className="font-mono-tabular overflow-x-auto rounded-lg border p-2 text-[0.6875rem] leading-relaxed"
          style={{
            backgroundColor: '#0A0D10',
            borderColor: '#263040',
            color: '#9AA6B8',
            colorScheme: 'only dark',
          }}
        >
          {packetJson}
        </pre>
      </footer>
    </section>
  );
}
