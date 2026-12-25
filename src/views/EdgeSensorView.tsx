import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Camera,
  MapPin,
  Pause,
  Play,
  RefreshCw,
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
  evaluateGpsReading,
  type GpsReading,
} from '../domain/gpsSpeedGuard';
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
import type {
  CorridorId,
  Direction,
  GpsSource,
  TelemetryPacket,
} from '../domain/types';
import {
  acquireCameraStream,
  attachAndPlayCameraStream,
  formatCameraError,
  hasActiveVideoTrack,
  listVideoInputDevices,
  prepareVideoElementForLiveStream,
  type VideoInputDeviceOption,
} from '../services/cameraStream';
import {
  HUD_RENDER_INTERVAL_MS,
  INFERENCE_INTERVAL_MS,
  runSingleFrameInference,
  type DetectedPersonBox,
  type PersonDetector,
} from '../services/visionDetector';
import { CrowdTierBadge } from '../components/CrowdTierBadge';
import {
  SensorCctvHud,
  type CameraInputMode,
  type CameraStreamState,
  type DetectorStatus,
} from '../components/SensorCctvHud';
import { useApp } from '../state/AppProvider';

export interface EdgeSensorViewProps {
  embedded?: boolean;
  initialBusId?: string;
}

function inferRouteFromBusId(busId: string | undefined): CorridorId | undefined {
  if (!busId) return undefined;
  const upper = busId.toUpperCase();
  const prefix = upper.split('-')[0];
  if (prefix && prefix in CORRIDORS) {
    return prefix as CorridorId;
  }
  return undefined;
}

function readQueryDefaults(): {
  busId?: string;
  routeId?: CorridorId;
  direction?: Direction;
  camMode?: CameraInputMode;
} {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const rawRoute = params.get('route');
  const rawBus = params.get('bus')?.trim().toUpperCase().slice(0, 32);
  const busId = rawBus && rawBus.length > 0 ? rawBus : undefined;
  const normalizedRoute = rawRoute?.trim().toUpperCase();
  const routeId =
    normalizedRoute && normalizedRoute in CORRIDORS
      ? (normalizedRoute as CorridorId)
      : inferRouteFromBusId(busId);
  const rawDir = params.get('dir');
  const direction =
    rawDir === 'outbound' || rawDir === 'inbound' ? rawDir : undefined;
  const camParam = params.get('cam');
  const camMode: CameraInputMode | undefined =
    camParam?.toLowerCase() === 'live' ? 'webcam' : undefined;
  return { busId, routeId, direction, camMode };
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
  const {
    store,
    control,
    roomId,
    syncMode,
    personDetectorLoader,
    mediaDevicesProvider,
    geolocationProvider,
  } = useApp();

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
  const [cameraMode, setCameraMode] = useState<CameraInputMode>(
    queryDefaults.camMode ?? 'simulated'
  );
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [simPreset, setSimPreset] = useState<SimFlowPreset>('normal');
  const [simPaused, setSimPaused] = useState<boolean>(false);
  const [speedPreset, setSpeedPreset] = useState<SpeedPreset>('cruising');
  const [gpsMode, setGpsMode] = useState<'route-replay' | 'real-gps'>('route-replay');
  const [gpsSource, setGpsSource] = useState<GpsSource>('route-replay');
  const [gpsBadgeLabel, setGpsBadgeLabel] = useState<string>('Route Replay');
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isIndoorSafeguardActive, setIsIndoorSafeguardActive] = useState<boolean>(false);
  const [liveGpsSpeedKmh, setLiveGpsSpeedKmh] = useState<number | null>(null);
  const [liveGpsSpeedLabel, setLiveGpsSpeedLabel] = useState<string | null>(null);
  const [liveGpsPos, setLiveGpsPos] = useState<{ lat: number; lng: number } | null>(null);

  const [orientation, setOrientation] = useState<TripwireOrientation>('horizontal');
  const [swapInOut, setSwapInOut] = useState<boolean>(false);
  const [fps, setFps] = useState<number>(30);

  const [modelLoading, setModelLoading] = useState<boolean>(false);
  const [detectorStatus, setDetectorStatus] = useState<DetectorStatus>('idle');
  const [cameraState, setCameraState] = useState<CameraStreamState>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [cameraRetryNonce, setCameraRetryNonce] = useState<number>(0);
  const [modelRetryNonce, setModelRetryNonce] = useState<number>(0);
  const [videoDevices, setVideoDevices] = useState<VideoInputDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [lastCrossingBadge, setLastCrossingBadge] = useState<{
    text: string;
    direction: 'in' | 'out';
    at: number;
  } | null>(null);
  const [detections, setDetections] = useState<DetectedPersonBox[]>([]);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [uploadedMediaType, setUploadedMediaType] = useState<'image' | 'video' | null>(null);

  const storeRef = useRef(store);
  storeRef.current = store;
  const cameraStateRef = useRef(cameraState);
  cameraStateRef.current = cameraState;
  const facingModeRef = useRef(facingMode);
  facingModeRef.current = facingMode;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const uploadedVideoRef = useRef<HTMLVideoElement | null>(null);
  const uploadedImageRef = useRef<HTMLImageElement | null>(null);
  const detectorRef = useRef<PersonDetector | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pendingCameraReleaseRef = useRef<Promise<void>>(Promise.resolve());
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const prevGpsRef = useRef<GpsReading | null>(null);
  const lastPinnedPosRef = useRef<{ lat: number; lng: number }>({
    lat: startBus?.lat ?? 24.8601,
    lng: startBus?.lng ?? 67.0721,
  });

  const counterRef = useRef(
    createDoorwayCounter({
      fleetType: CORRIDORS[routeId].fleetType,
      orientation: 'horizontal',
      swapInOut: false,
      maxMatchDistance: 0.42,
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
      publish: (packet) => storeRef.current.publishBus(packet),
      heartbeatMs: 3000,
      minBurstIntervalMs: 1000,
    })
  );

  const [counterSnap, setCounterSnap] = useState(() => counterRef.current.getSnapshot());
  const [replayState, setReplayState] = useState(() => replayRef.current.getState());
  const [simActors, setSimActors] = useState<SimActor[]>([]);
  const [lastPublishedAt, setLastPublishedAt] = useState<number | null>(null);
  const [lastOverrideLabel, setLastOverrideLabel] = useState<string | null>(null);
  const lastResetEpochRef = useRef(control.resetEpoch);

  const stopWebcamStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const ensureDetectorLoaded = useCallback(async (): Promise<PersonDetector> => {
    if (detectorRef.current) {
      setDetectorStatus('ready');
      return detectorRef.current;
    }
    setModelLoading(true);
    setDetectorStatus('loading');
    try {
      const detector = await personDetectorLoader();
      detectorRef.current = detector;
      setDetectorStatus('ready');
      setModelError(null);
      return detector;
    } catch (err) {
      setDetectorStatus('error');
      throw err;
    } finally {
      setModelLoading(false);
    }
  }, [personDetectorLoader]);

  const buildPacket = useCallback(
    (
      nowMs = Date.now(),
      overrides?: Partial<Pick<TelemetryPacket, 'lat' | 'lng' | 'speedKmh' | 'gpsSource'>>
    ): TelemetryPacket => {
      const corridor = CORRIDORS[routeId];
      const spec = FLEET_SPECS[corridor.fleetType];
      const snap = counterRef.current.getSnapshot();
      const rep = replayRef.current.getState();

      const activeLat = overrides?.lat ?? (gpsMode === 'real-gps' && liveGpsPos ? liveGpsPos.lat : rep.lat);
      const activeLng = overrides?.lng ?? (gpsMode === 'real-gps' && liveGpsPos ? liveGpsPos.lng : rep.lng);
      const activeSpeed =
        overrides?.speedKmh ??
        (gpsMode === 'real-gps' && liveGpsSpeedKmh !== null ? liveGpsSpeedKmh : rep.speedKmh);
      const activeGpsSource =
        overrides?.gpsSource ?? (gpsMode === 'real-gps' ? gpsSource : 'route-replay');

      return {
        busId,
        routeId,
        routeName: corridor.name,
        fleetType: corridor.fleetType,
        direction: rep.direction,
        destinationLabel: rep.destinationLabel,
        lat: activeLat,
        lng: activeLng,
        speedKmh: activeSpeed,
        gpsSource: activeGpsSource,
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
    [busId, fps, gpsMode, gpsSource, liveGpsPos, liveGpsSpeedKmh, routeId]
  );

  const buildPacketRef = useRef(buildPacket);
  buildPacketRef.current = buildPacket;

  const ingestDetections = useCallback(
    (boxes: Array<{ x: number; y: number }>, nowMs: number) => {
      const events = counterRef.current.processFrame(boxes, nowMs);
      if (events.length > 0) {
        const latest = events[events.length - 1];
        setLastCrossingBadge({
          text: latest.direction === 'in' ? '+1 IN' : '-1 OUT',
          direction: latest.direction,
          at: nowMs,
        });
        setCounterSnap(counterRef.current.getSnapshot());
        const sent = publisherRef.current.publishNow(
          buildPacketRef.current(nowMs),
          nowMs
        );
        if (sent) setLastPublishedAt(nowMs);
      }
    },
    []
  );

  const syncUiFromRefs = useCallback(() => {
    setCounterSnap(counterRef.current.getSnapshot());
    setReplayState(replayRef.current.getState());
  }, []);

  const currentPacket = useMemo(
    () => buildPacket(Date.now()),
    [buildPacket, counterSnap, replayState]
  );
  const packetJson = useMemo(() => serializeTelemetryPacket(currentPacket), [currentPacket]);
  const packetBytes = useMemo(() => getTelemetryPacketByteSize(currentPacket), [currentPacket]);

  // Unmount-only cleanup (publisher timers & webcam stream)
  useEffect(() => {
    const pub = publisherRef.current;
    return () => {
      pub.dispose();
      stopWebcamStream();
    };
  }, [stopWebcamStream]);

  // Auto-clear crossing pulse badge after 1.5s
  useEffect(() => {
    if (!lastCrossingBadge) return;
    const timer = setTimeout(() => {
      setLastCrossingBadge(null);
    }, 1500);
    return () => clearTimeout(timer);
  }, [lastCrossingBadge]);

  // Revoke previous object URL when replaced or on unmount
  useEffect(() => {
    if (!uploadedUrl) return;
    return () => {
      URL.revokeObjectURL(uploadedUrl);
    };
  }, [uploadedUrl]);

  // Honor global Reset Demo from TopNavBar or paired laptop room control
  useEffect(() => {
    if (control.resetEpoch === lastResetEpochRef.current) return;
    lastResetEpochRef.current = control.resetEpoch;
    publisherRef.current.clearPending();
    if (store.mode === 'firebase') {
      // Control doc can arrive before reset bus docs over Firestore: reset counter cleanly
      counterRef.current.reset();
    } else {
      const freshBus = store.getBus(busId);
      if (freshBus) {
        counterRef.current.syncFromBus(freshBus);
        replayRef.current.setIdentity(freshBus.routeId, freshBus.direction, {
          lat: freshBus.lat,
          lng: freshBus.lng,
        });
        lastPinnedPosRef.current = { lat: freshBus.lat, lng: freshBus.lng };
      } else {
        counterRef.current.reset();
      }
    }
    simRef.current.reset();
    setSimActors([]);
    syncUiFromRefs();
  }, [busId, control.resetEpoch, store, syncUiFromRefs]);

  // Simulated doorway animation loop at ~30fps (fed through real DoorwayCounter)
  useEffect(() => {
    if (cameraMode !== 'simulated') return;

    let frameCount = 0;
    let lastFpsSample = Date.now();
    const interval = setInterval(() => {
      const now = Date.now();
      const actors = simRef.current.step(HUD_RENDER_INTERVAL_MS);
      setSimActors(actors);
      ingestDetections(toCentroidDetections(actors), now);
      frameCount += 1;
      if (now - lastFpsSample >= 1000) {
        setFps(
          Math.min(30, Math.max(8, Math.round((frameCount * 1000) / (now - lastFpsSample))))
        );
        frameCount = 0;
        lastFpsSample = now;
      }
    }, HUD_RENDER_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [cameraMode, ingestDetections]);

  // Immediate Pairing Room presence publish when landing on /sensor with a room or live cam starts
  // (Skip when embedded in /demo so the laptop doesn't falsely appear as a connected phone in QrPairingModal)
  useEffect(() => {
    if (embedded) return;
    if (!roomId && cameraState !== 'live') return;
    const now = Date.now();
    const sent = publisherRef.current.publishNow(buildPacketRef.current(now), now);
    if (sent) setLastPublishedAt(now);
  }, [embedded, roomId, store, cameraState]);

  // My Webcam mode — Effect 1: Camera Stream Lifecycle (decoupled from COCO-SSD retries)
  useEffect(() => {
    if (cameraMode !== 'webcam') {
      stopWebcamStream();
      setCameraState('idle');
      return;
    }

    let cancelled = false;
    let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
    let attachedVideoEl: HTMLVideoElement | null = null;
    let activeStream: MediaStream | null = null;

    setCameraError(null);
    setCameraState('requesting');

    const clearWatchdog = () => {
      if (watchdogTimer) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
    };

    const handleVideoReady = () => {
      if (cancelled || !attachedVideoEl || attachedVideoEl.srcObject !== activeStream) return;
      if (attachedVideoEl.readyState >= 2 && attachedVideoEl.videoWidth > 0 && !attachedVideoEl.paused) {
        clearWatchdog();
      }
      if (attachedVideoEl.paused) {
        attachedVideoEl
          .play?.()
          .then(() => {
            if (!cancelled) setCameraState('live');
          })
          .catch(() => {
            if (!cancelled) setCameraState('needs-gesture');
          });
      }
    };

    const handleFramePlaying = () => {
      clearWatchdog();
    };

    const startCameraStream = async () => {
      try {
        await pendingCameraReleaseRef.current;
      } catch {
        // Ignore prior release errors
      }
      if (cancelled) return;

      if (!mediaDevicesProvider || typeof mediaDevicesProvider.getUserMedia !== 'function') {
        if (!cancelled) {
          const isInsecure =
            typeof window !== 'undefined' && window.isSecureContext === false;
          setCameraState('error');
          setCameraError(
            isInsecure
              ? 'Mobile browsers require HTTPS to open the camera. Open this page via HTTPS (Vercel or tunnel URL) or use Simulated Doorway.'
              : 'Webcam API is unavailable in this browser. Switch to Simulated Doorway or use Stage Overrides.'
          );
        }
        return;
      }

      try {
        const stream = await acquireCameraStream(
          mediaDevicesProvider,
          facingMode,
          selectedDeviceId || undefined
        );
        if (cancelled) {
          const releasePromise = (async () => {
            if (stream && typeof stream.getTracks === 'function') {
              stream.getTracks().forEach((t) => t.stop());
            }
          })();
          pendingCameraReleaseRef.current = releasePromise;
          return;
        }

        void listVideoInputDevices(mediaDevicesProvider).then((devices) => {
          if (!cancelled) setVideoDevices(devices);
        });

        activeStream = stream;
        if (stream && typeof stream.getTracks === 'function') {
          streamRef.current = stream;
          for (const track of stream.getTracks()) {
            if ('onended' in track) {
              track.onended = () => {
                if (!cancelled && document.visibilityState === 'visible') {
                  setCameraState('error');
                  setCameraError(
                    'Camera stream stopped. Tap Retry Camera to resume live doorway counting.'
                  );
                }
              };
            }
            if ('onunmute' in track) {
              track.onunmute = () => {
                if (
                  !cancelled &&
                  videoRef.current &&
                  videoRef.current.srcObject === stream &&
                  videoRef.current.paused
                ) {
                  videoRef.current
                    .play?.()
                    .then(() => {
                      if (!cancelled) setCameraState('live');
                    })
                    .catch(() => {
                      if (!cancelled) setCameraState('needs-gesture');
                    });
                }
              };
            }
          }
        }

        const videoEl = videoRef.current;
        if (videoEl) {
          attachedVideoEl = videoEl;
          videoEl.addEventListener('loadedmetadata', handleVideoReady);
          videoEl.addEventListener('canplay', handleVideoReady);
          videoEl.addEventListener('playing', handleFramePlaying);
          videoEl.addEventListener('loadeddata', handleFramePlaying);

          const nextState = await attachAndPlayCameraStream(videoEl, stream);
          if (!cancelled) {
            setCameraState(nextState);
            if (
              nextState === 'live' &&
              typeof MediaStream !== 'undefined' &&
              stream instanceof MediaStream
            ) {
              watchdogTimer = setTimeout(() => {
                if (cancelled) return;
                const el = videoRef.current;
                if (
                  el &&
                  el.srcObject === stream &&
                  (el.paused || el.readyState < 2 || el.videoWidth === 0)
                ) {
                  setCameraState('needs-gesture');
                }
              }, 3500);
            }
          }
        } else if (!cancelled) {
          setCameraState('live');
        }
      } catch (err) {
        if (!cancelled) {
          setCameraState('error');
          setFps(0);
          setCameraError(formatCameraError(err));
          void listVideoInputDevices(mediaDevicesProvider).then((devices) => {
            if (!cancelled) setVideoDevices(devices);
          });
        }
      }
    };

    void listVideoInputDevices(mediaDevicesProvider).then((devices) => {
      if (!cancelled) setVideoDevices(devices);
    });
    void startCameraStream();

    return () => {
      cancelled = true;
      clearWatchdog();
      if (attachedVideoEl) {
        attachedVideoEl.removeEventListener('loadedmetadata', handleVideoReady);
        attachedVideoEl.removeEventListener('canplay', handleVideoReady);
        attachedVideoEl.removeEventListener('playing', handleFramePlaying);
        attachedVideoEl.removeEventListener('loadeddata', handleFramePlaying);
      }
      stopWebcamStream();
    };
  }, [
    cameraMode,
    cameraRetryNonce,
    facingMode,
    mediaDevicesProvider,
    selectedDeviceId,
    stopWebcamStream,
  ]);

  // My Webcam mode — Effect 2: On-Device COCO-SSD Detector Loop (independent from stream)
  useEffect(() => {
    if (cameraMode !== 'webcam') {
      return;
    }

    let cancelled = false;
    let inferTimer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;

    setDetections([]);

    const startDetectorLoop = async () => {
      try {
        const detector = await ensureDetectorLoaded();
        if (cancelled) return;

        const scheduleNext = (delayMs: number) => {
          if (cancelled) return;
          inferTimer = setTimeout(runFrame, delayMs);
        };

        const runFrame = async () => {
          if (cancelled) return;
          if (cameraStateRef.current === 'error') {
            setDetections([]);
            setFps(0);
            scheduleNext(INFERENCE_INTERVAL_MS);
            return;
          }
          if (inFlight || !videoRef.current) {
            scheduleNext(INFERENCE_INTERVAL_MS);
            return;
          }
          inFlight = true;
          const startedAt = Date.now();
          let nextDelay = INFERENCE_INTERVAL_MS;
          try {
            const boxes = await runSingleFrameInference(detector, videoRef.current);
            if (cancelled) return;
            setDetections(boxes);
            const alignedBoxes =
              facingModeRef.current === 'user'
                ? boxes.map((b) => ({ ...b, x: 1 - b.x }))
                : boxes;
            ingestDetections(alignedBoxes, startedAt);
            const elapsed = Math.max(1, Date.now() - startedAt);
            nextDelay = Math.max(INFERENCE_INTERVAL_MS, elapsed);
            if (cameraStateRef.current === 'live') {
              setFps(Math.min(30, Math.max(1, Math.round(1000 / nextDelay))));
            }
          } catch {
            // Skip transient frame error
          } finally {
            inFlight = false;
            scheduleNext(nextDelay);
          }
        };

        scheduleNext(INFERENCE_INTERVAL_MS);
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof Error && err.message
              ? err.message
              : 'On-device model failed to load.';
          setModelError(
            `${message} Live preview and Stage Overrides still work; tap Retry AI or switch to Simulated Doorway.`
          );
        }
      }
    };

    void startDetectorLoop();

    return () => {
      cancelled = true;
      if (inferTimer) clearTimeout(inferTimer);
    };
  }, [
    cameraMode,
    ensureDetectorLoaded,
    ingestDetections,
    modelRetryNonce,
  ]);

  // Keep mobile screen awake while live camera is running and recover on visibility return
  useEffect(() => {
    if (cameraMode !== 'webcam') return;

    let disposed = false;

    const releaseWakeLock = async () => {
      const lock = wakeLockRef.current;
      wakeLockRef.current = null;
      if (lock) {
        try {
          await lock.release();
        } catch {
          // Ignore release failures
        }
      }
    };

    const requestWakeLock = async () => {
      if (disposed || cameraState !== 'live') return;
      const wl = (
        typeof navigator !== 'undefined'
          ? (navigator as Navigator & {
              wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> };
            }).wakeLock
          : undefined
      );
      if (!wl || typeof wl.request !== 'function' || wakeLockRef.current) return;
      try {
        const sentinel = await wl.request('screen');
        if (disposed) {
          await sentinel.release();
        } else {
          wakeLockRef.current = sentinel;
        }
      } catch {
        // Wake lock is optional best-effort
      }
    };

    if (cameraState === 'live') {
      void requestWakeLock();
    }

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        void releaseWakeLock();
        return;
      }
      const stream = streamRef.current;
      const hasEndedTrack =
        stream &&
        typeof stream.getTracks === 'function' &&
        stream.getTracks().some((t) => t.readyState === 'ended');
      if (hasEndedTrack) {
        setCameraRetryNonce((n) => n + 1);
        return;
      }
      if (videoRef.current?.paused && videoRef.current.srcObject) {
        videoRef.current.play?.().catch(() => {
          setCameraState('needs-gesture');
        });
      }
      void requestWakeLock();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void releaseWakeLock();
    };
  }, [cameraMode, cameraState]);

  // Uploaded Video mode: yielding ~8-10 Hz inference loop
  useEffect(() => {
    if (cameraMode !== 'upload' || uploadedMediaType !== 'video' || !uploadedUrl) {
      return;
    }

    let cancelled = false;
    let inFlight = false;
    let inferTimer: ReturnType<typeof setTimeout> | null = null;

    const startVideoDetection = async () => {
      setCameraError(null);
      try {
        const detector = await ensureDetectorLoaded();
        if (cancelled) return;

        const scheduleNext = (delayMs: number) => {
          if (cancelled) return;
          inferTimer = setTimeout(runFrame, delayMs);
        };

        const runFrame = async () => {
          if (cancelled) return;
          if (inFlight || !uploadedVideoRef.current) {
            scheduleNext(INFERENCE_INTERVAL_MS);
            return;
          }
          inFlight = true;
          const now = Date.now();
          let nextDelay = INFERENCE_INTERVAL_MS;
          try {
            const boxes = await runSingleFrameInference(
              detector,
              uploadedVideoRef.current
            );
            if (cancelled) return;
            setDetections(boxes);
            ingestDetections(boxes, now);
            const elapsed = Math.max(1, Date.now() - now);
            nextDelay = Math.max(INFERENCE_INTERVAL_MS, elapsed);
            setFps(Math.min(30, Math.max(1, Math.round(1000 / nextDelay))));
          } catch {
            // Ignore transient decode error
          } finally {
            inFlight = false;
            scheduleNext(nextDelay);
          }
        };

        scheduleNext(INFERENCE_INTERVAL_MS);
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof Error && err.message
              ? err.message
              : 'On-device COCO-SSD model failed to load.';
          setCameraError(`${message} Switch back to Simulated Doorway or use Stage Overrides.`);
        }
      }
    };

    startVideoDetection();
    return () => {
      cancelled = true;
      if (inferTimer) clearTimeout(inferTimer);
    };
  }, [cameraMode, ensureDetectorLoaded, ingestDetections, uploadedMediaType, uploadedUrl]);

  // Real Device GPS mode
  useEffect(() => {
    if (gpsMode !== 'real-gps') {
      setGpsSource('route-replay');
      setGpsBadgeLabel('Route Replay');
      setIsIndoorSafeguardActive(false);
      setGpsError(null);
      prevGpsRef.current = null;
      return;
    }

    if (!geolocationProvider || typeof geolocationProvider.watchPosition !== 'function') {
      setGpsError('Geolocation is unavailable in this browser. Staying on Route Replay.');
      setGpsMode('route-replay');
      return;
    }

    setGpsError(null);
    const watchId = geolocationProvider.watchPosition(
      (position) => {
        const reading: GpsReading = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          speedMs: position.coords.speed,
          timestampMs: position.timestamp ?? Date.now(),
        };
        const evaluated = evaluateGpsReading(
          reading,
          prevGpsRef.current,
          routeId,
          direction,
          lastPinnedPosRef.current
        );
        prevGpsRef.current = reading;
        if (!evaluated.isIndoorSafeguardActive) {
          lastPinnedPosRef.current = { lat: evaluated.lat, lng: evaluated.lng };
        }
        setLiveGpsPos({ lat: evaluated.lat, lng: evaluated.lng });
        setLiveGpsSpeedKmh(evaluated.speedKmh);
        setLiveGpsSpeedLabel(evaluated.speedLabel);
        setGpsSource(evaluated.gpsSource);
        setGpsBadgeLabel(evaluated.badgeLabel);
        setIsIndoorSafeguardActive(evaluated.isIndoorSafeguardActive);

        const now = Date.now();
        const sent = publisherRef.current.publishNow(
          buildPacketRef.current(now, {
            lat: evaluated.lat,
            lng: evaluated.lng,
            speedKmh: evaluated.speedKmh,
            gpsSource: evaluated.gpsSource,
          }),
          now
        );
        if (sent) setLastPublishedAt(now);
      },
      (err) => {
        setGpsError(err.message || 'Location permission denied.');
      },
      { enableHighAccuracy: true, maximumAge: 2000 }
    );

    return () => {
      geolocationProvider.clearWatch(watchId);
    };
  }, [direction, geolocationProvider, gpsMode, routeId]);

  // 3s telemetry heartbeat & route replay advancement
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      if (gpsMode === 'route-replay') {
        const step = replayRef.current.advance(3000);
        if (step.reversed) {
          counterRef.current.resetForTerminalReversal();
          setDirection(step.direction);
        }
        lastPinnedPosRef.current = { lat: step.lat, lng: step.lng };
        setReplayState(step);
        setCounterSnap(counterRef.current.getSnapshot());
      }

      const packet = buildPacketRef.current(now);
      const sent = publisherRef.current.publishHeartbeat(packet, now);
      if (sent) setLastPublishedAt(now);
    }, 3000);

    return () => clearInterval(timer);
  }, [gpsMode]);

  const handleUploadFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isVideo = file.type.startsWith('video/');
    const objectUrl = URL.createObjectURL(file);
    setUploadedUrl(objectUrl);
    setUploadedMediaType(isVideo ? 'video' : 'image');
    setCameraError(null);
    setDetections([]);
  };

  const handleUploadedImageLoad = async () => {
    if (!uploadedImageRef.current) return;
    try {
      const detector = await ensureDetectorLoaded();
      const boxes = await runSingleFrameInference(detector, uploadedImageRef.current);
      setDetections(boxes);
      ingestDetections(boxes, Date.now());
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'On-device COCO-SSD model failed to load.';
      setCameraError(`${message} Switch back to Simulated Doorway or use Stage Overrides.`);
    }
  };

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
      lastPinnedPosRef.current = { lat: existing.lat, lng: existing.lng };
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
    setGpsMode('route-replay');
    setSpeedPreset(preset);
    replayRef.current.setSpeedPreset(preset);
    setReplayState(replayRef.current.getState());
    const now = Date.now();
    const sent = publisherRef.current.publishNow(
      buildPacket(now, {
        speedKmh: replayRef.current.getState().speedKmh,
        gpsSource: 'route-replay',
      }),
      now
    );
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

  const handleTapStartCamera = () => {
    const videoEl = videoRef.current;
    const activeStream = streamRef.current;
    if (videoEl && hasActiveVideoTrack(activeStream)) {
      prepareVideoElementForLiveStream(videoEl);
      if (videoEl.srcObject !== activeStream) {
        videoEl.srcObject = activeStream;
      }
      const playResult = videoEl.play?.();
      if (playResult && typeof playResult.then === 'function') {
        playResult
          .then(() => setCameraState('live'))
          .catch((err) => {
            setCameraState('error');
            setCameraError(formatCameraError(err));
          });
      } else {
        setCameraState('live');
      }
      return;
    }
    setCameraError(null);
    setCameraRetryNonce((n) => n + 1);
  };

  const handleRetryCamera = () => {
    setCameraError(null);
    setCameraRetryNonce((n) => n + 1);
  };

  const handleRetryAi = () => {
    setModelError(null);
    setModelRetryNonce((n) => n + 1);
  };

  const handleStageOverride = (delta: number | 'reset') => {
    if (delta === 'reset') {
      counterRef.current.reset();
      setLastOverrideLabel('Reset');
    } else {
      counterRef.current.applyOverride(delta);
      setLastOverrideLabel(delta === 15 ? 'Rush Hour +15' : delta > 0 ? `+${delta}` : `${delta}`);
    }
    setCounterSnap(counterRef.current.getSnapshot());
    const now = Date.now();
    const sent = publisherRef.current.publishNow(buildPacket(now), now);
    if (sent) setLastPublishedAt(now);
  };

  const corridor = CORRIDORS[routeId];
  const crowdTier = classifyCrowdTier(counterSnap.occupancy, corridor.fleetType);
  const speedLabel =
    gpsMode === 'real-gps' && liveGpsSpeedLabel
      ? liveGpsSpeedLabel
      : replayState.speedKmh === 0
        ? '0 km/h (At Rest)'
        : `${replayState.speedKmh} km/h`;

  const HeadingTag = embedded ? 'h2' : 'h1';

  return (
    <section
      className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-3 p-3 sm:p-4"
      style={{
        paddingBlockEnd: 'max(0.75rem, env(safe-area-inset-bottom))',
        paddingInlineStart: 'max(0.75rem, env(safe-area-inset-left))',
        paddingInlineEnd: 'max(0.75rem, env(safe-area-inset-right))',
      }}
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

        <div className="flex flex-wrap items-center gap-2">
          {roomId ? (
            <span
              className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
              data-testid="sensor-room-badge"
              style={{
                backgroundColor: 'var(--surface-card)',
                borderColor: syncMode === 'firebase' ? '#38BDF8' : '#F59E0B',
                color: syncMode === 'firebase' ? '#38BDF8' : '#F59E0B',
              }}
            >
              Room {roomId} • {syncMode === 'firebase' ? 'Firebase Sync' : 'Local BroadcastChannel'}
            </span>
          ) : null}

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
      </div>

      {/* Inline Camera / Model Recovery Notice (single combined alert banner) */}
      {(cameraError || modelError) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs sm:text-sm"
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.14)',
            borderColor: '#EF4444',
            color: 'var(--text-primary)',
          }}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertTriangle className="size-4 shrink-0 text-red-400" aria-hidden="true" />
            <span>{[cameraError, modelError].filter(Boolean).join(' • ')}</span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {cameraError && (
              <button
                type="button"
                onClick={handleRetryCamera}
                className="touch-target rounded-lg border px-3 py-1.5 text-xs font-bold"
                style={{
                  backgroundColor: 'var(--surface-interactive)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                Retry Camera
              </button>
            )}
            {modelError && (
              <button
                type="button"
                onClick={handleRetryAi}
                className="touch-target rounded-lg border px-3 py-1.5 text-xs font-bold"
                style={{
                  backgroundColor: 'var(--surface-interactive)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                Retry AI
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setCameraError(null);
                setModelError(null);
                setCameraMode('simulated');
              }}
              className="touch-target rounded-lg border px-3 py-1.5 text-xs font-bold"
              style={{
                backgroundColor: 'var(--grab-bar-yellow)',
                borderColor: 'var(--grab-bar-yellow)',
                color: '#0B0E11',
              }}
            >
              Switch to Simulated Doorway
            </button>
          </div>
        </div>
      )}

      {/* Always-Dark CCTV HUD (positioned above-the-fold for mobile QR scans) */}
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
        cameraState={cameraState}
        cameraError={cameraError}
        detectorStatus={detectorStatus}
        detectedCount={detections.length}
        lastCrossingBadge={lastCrossingBadge}
        mirrorPreview={facingMode === 'user'}
        onTapStartCamera={handleTapStartCamera}
        onRetryCamera={handleRetryCamera}
        onToggleOrientation={handleToggleOrientation}
        onSwitchCamera={() => {
          setSelectedDeviceId('');
          setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
        }}
        actors={simActors}
        detections={detections}
        videoRef={videoRef}
        uploadedImageUrl={uploadedUrl}
        uploadedVideoRef={uploadedVideoRef}
        uploadedMediaType={uploadedMediaType}
        uploadedImageRef={uploadedImageRef}
        onUploadedImageLoad={handleUploadedImageLoad}
        isIndoorSafeguardActive={isIndoorSafeguardActive}
      />

      {modelLoading && (
        <p className="font-mono-tabular text-xs font-semibold text-amber-400" aria-live="polite">
          Loading on-device COCO-SSD detector (320×180 16:9 offscreen buffer)...
        </p>
      )}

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
            onClick={() => {
              setCameraError(null);
              setModelError(null);
              setCameraMode('simulated');
            }}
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
            onClick={() => {
              setCameraError(null);
              setModelError(null);
              setCameraMode('upload');
            }}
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

        {/* Webcam Controls */}
        {cameraMode === 'webcam' && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Active lens: <strong className="uppercase">{facingMode === 'environment' ? 'Rear' : 'Front'}</strong> • 320×180 (16:9) local inference
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedDeviceId('');
                  setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
                }}
                className="touch-target surface-interactive inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Switch Camera ({facingMode === 'environment' ? 'Front' : 'Rear'})
              </button>
            </div>
            {videoDevices.length > 1 && (
              <label className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span style={{ color: 'var(--text-secondary)' }}>Camera device</span>
                <select
                  aria-label="Camera device"
                  value={selectedDeviceId}
                  onChange={(e) => {
                    setCameraError(null);
                    setSelectedDeviceId(e.target.value);
                  }}
                  className="touch-target surface-interactive min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="">Auto ({facingMode === 'environment' ? 'Rear' : 'Front'})</option>
                  {videoDevices.map((dev) => (
                    <option key={dev.deviceId} value={dev.deviceId}>
                      {dev.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {orientation === 'horizontal' && (
              <p className="text-[0.6875rem]" style={{ color: 'var(--text-secondary)' }}>
                Walking left↔right across camera? Tap Flip H ↔ V for vertical counting.
              </p>
            )}
          </div>
        )}

        {/* Upload Media Controls */}
        {cameraMode === 'upload' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="touch-target surface-interactive inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold">
              <Upload className="size-3.5" aria-hidden="true" />
              Choose Photo or Video
              <input
                type="file"
                accept="image/*,video/*"
                onChange={handleUploadFile}
                aria-label="Upload doorway photo or video"
                className="sr-only"
              />
            </label>
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Processed 100% locally via COCO-SSD • 0 B uploaded
            </span>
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
            maxLength={32}
            value={busId}
            onChange={(e) => setBusId(e.target.value.trim().slice(0, 32) || defaultBusIdForRoute(routeId))}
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

      {/* Speed & GPS Controls */}
      <div className="surface-card flex flex-col gap-2 rounded-xl p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Speed Source
            </span>
            <button
              type="button"
              onClick={() => setGpsMode('route-replay')}
              aria-pressed={gpsMode === 'route-replay'}
              className="touch-target rounded-md border px-2.5 py-1 text-xs font-semibold"
              style={{
                backgroundColor:
                  gpsMode === 'route-replay'
                    ? 'var(--tripwire-blue)'
                    : 'var(--surface-interactive)',
                borderColor:
                  gpsMode === 'route-replay'
                    ? 'var(--tripwire-blue)'
                    : 'var(--border-hairline)',
                color: gpsMode === 'route-replay' ? '#0B0E11' : 'var(--text-primary)',
              }}
            >
              Route Replay
            </button>
            <button
              type="button"
              onClick={() => setGpsMode('real-gps')}
              aria-pressed={gpsMode === 'real-gps'}
              className="touch-target inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold"
              style={{
                backgroundColor:
                  gpsMode === 'real-gps'
                    ? 'var(--fleet-green-line-badge)'
                    : 'var(--surface-interactive)',
                borderColor:
                  gpsMode === 'real-gps'
                    ? 'var(--fleet-green-line)'
                    : 'var(--border-hairline)',
                color: gpsMode === 'real-gps' ? '#FFFFFF' : 'var(--text-primary)',
              }}
            >
              <MapPin className="size-3.5" aria-hidden="true" />
              Real Device GPS
            </button>
          </div>

          <span
            className="font-mono-tabular rounded border px-2 py-0.5 text-[0.6875rem] font-semibold"
            data-testid="gps-status-badge"
            style={{
              backgroundColor: isIndoorSafeguardActive
                ? 'rgba(245, 158, 11, 0.16)'
                : 'var(--surface-interactive)',
              borderColor: isIndoorSafeguardActive
                ? '#F59E0B'
                : 'var(--border-hairline)',
              color: isIndoorSafeguardActive ? '#FBBF24' : 'var(--text-primary)',
            }}
          >
            {gpsBadgeLabel}
          </span>
        </div>

        {gpsError && (
          <p
            role="alert"
            className="rounded-md border px-2.5 py-1.5 text-xs font-medium"
            style={{
              backgroundColor: 'rgba(220, 38, 38, 0.12)',
              borderColor: '#DC2626',
              color: 'var(--text-primary)',
            }}
          >
            {gpsError}
          </p>
        )}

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
              aria-pressed={gpsMode === 'route-replay' && speedPreset === opt.id}
              className="touch-target rounded-md border px-2.5 py-1.5 text-xs font-semibold transition hover:brightness-110 active:scale-[0.98]"
              style={{
                backgroundColor:
                  gpsMode === 'route-replay' && speedPreset === opt.id
                    ? 'var(--tripwire-blue)'
                    : 'var(--surface-interactive)',
                borderColor:
                  gpsMode === 'route-replay' && speedPreset === opt.id
                    ? 'var(--tripwire-blue)'
                    : 'var(--border-hairline)',
                color:
                  gpsMode === 'route-replay' && speedPreset === opt.id
                    ? '#0B0E11'
                    : 'var(--text-primary)',
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 44x44px Stage Override Pad */}
      <div className="surface-card flex flex-col gap-2 rounded-xl p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Stage Overrides (Instant Publish)
          </span>
          <span
            className="font-mono-tabular text-xs font-semibold"
            style={{ color: 'var(--text-primary)' }}
            data-testid="stage-override-status"
          >
            ONBOARD: {counterSnap.occupancy}/{counterSnap.maxCapacity} • IN: {counterSnap.boardedCount} • OUT: {counterSnap.alightedCount}
            {lastOverrideLabel ? ` (${lastOverrideLabel})` : ''}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => handleStageOverride(1)}
            className="stage-override-btn surface-interactive font-mono-tabular rounded-lg text-sm font-bold transition hover:brightness-110 active:scale-[0.98]"
          >
            +1
          </button>
          <button
            type="button"
            onClick={() => handleStageOverride(-1)}
            className="stage-override-btn surface-interactive font-mono-tabular rounded-lg text-sm font-bold transition hover:brightness-110 active:scale-[0.98]"
          >
            -1
          </button>
          <button
            type="button"
            onClick={() => handleStageOverride(5)}
            className="stage-override-btn surface-interactive font-mono-tabular rounded-lg text-sm font-bold transition hover:brightness-110 active:scale-[0.98]"
          >
            +5
          </button>
          <button
            type="button"
            onClick={() => handleStageOverride(-5)}
            className="stage-override-btn surface-interactive font-mono-tabular rounded-lg text-sm font-bold transition hover:brightness-110 active:scale-[0.98]"
          >
            -5
          </button>
          <button
            type="button"
            onClick={() => handleStageOverride(15)}
            className="stage-override-btn rounded-lg border text-sm font-bold transition hover:brightness-110 active:scale-[0.98]"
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
            className="stage-override-btn rounded-lg border text-sm font-bold transition hover:brightness-110 active:scale-[0.98]"
            style={{
              backgroundColor: '#DC2626',
              borderColor: '#DC2626',
              color: '#FFFFFF',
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
          <span
            className="font-mono-tabular font-semibold"
            style={{ color: 'var(--crowd-seats-free)' }}
          >
            {packetBytes} B Telemetry Packet • 0 B video uploaded
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>
            {lastPublishedAt
              ? `Published ${Math.max(0, Math.round((Date.now() - lastPublishedAt) / 1000))}s ago`
              : 'Ready to publish'}
          </span>
        </div>
        <pre
          className="font-mono-tabular whitespace-pre-wrap break-all rounded-lg border p-2 text-[0.6875rem] leading-relaxed"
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
