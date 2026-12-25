import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  ChatRequestPayload,
  ChatResponsePayload,
} from '../domain/assistantEngine';
import type { ResolvedPlace } from '../domain/placeResolver';
import type {
  AppView,
  CommuterTab,
  ControlState,
  CorridorId,
  DirectionFilter,
  LanguageMode,
  LatLng,
  TelemetryPacket,
  TelemetryStore,
  ThemeMode,
  WeatherState,
} from '../domain/types';
import {
  parseRoomIdFromSearch,
  readFirebaseConfig,
  sanitizeRoomId,
  type FirebaseWebConfig,
} from '../store/firebaseConfig';
import type { RoomFirestoreTransport } from '../store/firestoreTransport';
import { createFleetReplayEngine, type FleetReplayEngine } from '../store/fleetReplay';
import { createTelemetryStore } from '../store/telemetryStore';
import {
  createLazyCocoSsdLoader,
  type PersonDetectorLoader,
} from '../services/visionDetector';

export interface MediaDevicesLike {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  enumerateDevices?(): Promise<MediaDeviceInfo[]>;
}

export interface GeolocationLike {
  watchPosition(
    successCallback: PositionCallback,
    errorCallback?: PositionErrorCallback | null,
    options?: PositionOptions
  ): number;
  clearWatch(watchId: number): void;
}

export type WeatherFetcher = () => Promise<WeatherState>;
export type RoadDistanceFetcher = (
  origin: LatLng,
  destination: LatLng
) => Promise<{ distanceKm: number; source: 'osrm' | 'haversine-fallback' }>;

export interface AppContextValue {
  store: TelemetryStore;
  buses: TelemetryPacket[];
  control: ControlState;
  roomId: string | null;
  syncMode: 'local' | 'firebase';
  isFirebaseReady: boolean;
  joinPairingRoom: (roomCode: string) => void;
  leavePairingRoom: () => void;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  languageMode: LanguageMode;
  setLanguageMode: (mode: LanguageMode) => void;
  toggleLanguageMode: () => void;
  currentPath: AppView;
  navigate: (path: AppView) => void;
  weather: WeatherState;
  roadDistanceFetcher?: RoadDistanceFetcher;
  chatFetcher?: (payload: ChatRequestPayload) => Promise<ChatResponsePayload>;
  personDetectorLoader: PersonDetectorLoader;
  mediaDevicesProvider?: MediaDevicesLike;
  geolocationProvider?: GeolocationLike;
  commuterTab: CommuterTab;
  setCommuterTab: (tab: CommuterTab) => void;
  selectedStopId: string;
  setSelectedStopId: (stopId: string) => void;
  directionFilter: DirectionFilter;
  setDirectionFilter: (filter: DirectionFilter) => void;
  originId: string;
  setOriginId: (id: string) => void;
  destinationId: string;
  setDestinationId: (id: string) => void;
  originPlaceOverride: ResolvedPlace | null;
  destinationPlaceOverride: ResolvedPlace | null;
  setDynamicOrigin: (place: ResolvedPlace | null) => void;
  setDynamicDestination: (place: ResolvedPlace | null) => void;
  selectedBusId: string | null;
  setSelectedBusId: (busId: string | null) => void;
  highlightedCorridors: CorridorId[];
  setHighlightedCorridors: (corridors: CorridorId[]) => void;
  highlightedStops: string[];
  setHighlightedStops: (stopIds: string[]) => void;
  resetDemo: () => void;
  dispatchReliefBus: (routeId: CorridorId) => TelemetryPacket | null;
  pairModalOpen: boolean;
  setPairModalOpen: (open: boolean) => void;
  nowMs: number;
}

const DEFAULT_WEATHER_STATE: WeatherState = {
  city: 'Karachi',
  temperatureC: 29,
  precipitationMm: 0,
  conditionLabel: 'Clear',
  rainBufferMin: 0,
  isFallback: true,
  updatedAt: 0,
};

function normalizePath(pathname: string): AppView {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/sensor' || clean === '/control' || clean === '/demo') {
    return clean;
  }
  return '/';
}

const AppContext = createContext<AppContextValue | null>(null);

export interface AppProviderProps {
  children: ReactNode;
  store?: TelemetryStore;
  initialPath?: AppView;
  initialRoomId?: string;
  firebaseConfig?: FirebaseWebConfig | null;
  firestoreTransport?: RoomFirestoreTransport;
  initialTheme?: ThemeMode;
  initialWeather?: WeatherState;
  weatherFetcher?: WeatherFetcher;
  roadDistanceFetcher?: RoadDistanceFetcher;
  chatFetcher?: (payload: ChatRequestPayload) => Promise<ChatResponsePayload>;
  personDetectorLoader?: PersonDetectorLoader;
  mediaDevicesProvider?: MediaDevicesLike;
  geolocationProvider?: GeolocationLike;
  disableReplayInterval?: boolean;
}

const defaultPersonDetectorLoader = createLazyCocoSsdLoader();

export function AppProvider({
  children,
  store: injectedStore,
  initialPath,
  initialRoomId,
  firebaseConfig,
  firestoreTransport,
  initialTheme = 'dark',
  initialWeather,
  weatherFetcher,
  roadDistanceFetcher,
  chatFetcher,
  personDetectorLoader,
  mediaDevicesProvider,
  geolocationProvider,
  disableReplayInterval = false,
}: AppProviderProps) {
  const resolvedFirebaseConfig = useMemo(
    () => (firebaseConfig !== undefined ? firebaseConfig : readFirebaseConfig()),
    [firebaseConfig]
  );
  const isFirebaseReady = Boolean(resolvedFirebaseConfig || firestoreTransport);

  const [roomId, setRoomId] = useState<string | null>(() => {
    if (injectedStore?.roomId) return sanitizeRoomId(injectedStore.roomId);
    return sanitizeRoomId(initialRoomId) ?? parseRoomIdFromSearch();
  });

  const ownsStoreRef = useRef(!injectedStore);
  const [activeStore, setActiveStore] = useState<TelemetryStore>(() => {
    if (injectedStore) return injectedStore;
    const startRoom = sanitizeRoomId(initialRoomId) ?? parseRoomIdFromSearch();
    return createTelemetryStore({
      roomId: startRoom,
      firebaseConfig: resolvedFirebaseConfig,
      firestoreTransport,
    });
  });
  const storeRef = useRef<TelemetryStore>(activeStore);
  storeRef.current = activeStore;
  const replayRef = useRef<FleetReplayEngine | null>(null);

  const [buses, setBuses] = useState<TelemetryPacket[]>(() =>
    activeStore.getBuses()
  );
  const [control, setControl] = useState<ControlState>(() =>
    activeStore.getControlState()
  );
  const [syncMode, setSyncMode] = useState<'local' | 'firebase'>(activeStore.mode);
  const [theme, setThemeState] = useState<ThemeMode>(initialTheme);
  const [languageMode, setLanguageMode] = useState<LanguageMode>('en');
  const [currentPath, setCurrentPath] = useState<AppView>(() =>
    initialPath ?? normalizePath(typeof window !== 'undefined' ? window.location.pathname : '/')
  );
  const [weather, setWeather] = useState<WeatherState>(
    initialWeather ?? { ...DEFAULT_WEATHER_STATE, updatedAt: Date.now() }
  );
  const [commuterTab, setCommuterTab] = useState<CommuterTab>('stop');
  const [selectedStopId, setSelectedStopId] = useState<string>('baloch-colony');
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('all');
  const [originId, setOriginIdState] = useState<string>('naya-nazimabad');
  const [destinationId, setDestinationIdState] = useState<string>('zaitoon-ashraf-it-park');
  const [originPlaceOverride, setOriginPlaceOverride] = useState<ResolvedPlace | null>(null);
  const [destinationPlaceOverride, setDestinationPlaceOverride] = useState<ResolvedPlace | null>(null);
  const setOriginId = useCallback((id: string) => {
    setOriginPlaceOverride(null);
    setOriginIdState(id);
  }, []);
  const setDestinationId = useCallback((id: string) => {
    setDestinationPlaceOverride(null);
    setDestinationIdState(id);
  }, []);
  const setDynamicOrigin = useCallback((place: ResolvedPlace | null) => {
    setOriginPlaceOverride(place);
    if (place) setOriginIdState(place.id);
  }, []);
  const setDynamicDestination = useCallback((place: ResolvedPlace | null) => {
    setDestinationPlaceOverride(place);
    if (place) setDestinationIdState(place.id);
  }, []);
  const [selectedBusId, setSelectedBusId] = useState<string | null>('R2-04');
  const [highlightedCorridors, setHighlightedCorridors] = useState<CorridorId[]>([]);
  const [highlightedStops, setHighlightedStops] = useState<string[]>(['baloch-colony']);
  const [pairModalOpen, setPairModalOpen] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Sync theme to <meta name="color-scheme"> and <html data-theme>
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'color-scheme';
      document.head.appendChild(meta);
    }
    meta.content = theme;
  }, [theme]);

  // Subscribe to TelemetryStore & dispose owned store only when activeStore changes or unmounts
  useEffect(() => {
    const store = activeStore;
    setSyncMode(store.mode);
    const unsubscribe = store.subscribe((snapshot) => {
      setBuses(snapshot.buses);
      setControl(snapshot.control);
      setSyncMode(store.mode);
      setNowMs(Date.now());
    });

    return () => {
      unsubscribe();
      if (ownsStoreRef.current) {
        store.dispose();
      }
    };
  }, [activeStore]);

  // Persistent 4-bus fleet replay & staleness clock (never disposes the store on route navigation)
  useEffect(() => {
    const skipReplayForPairedSensor =
      activeStore.mode === 'firebase' && currentPath === '/sensor';
    if (!disableReplayInterval && !skipReplayForPairedSensor) {
      const replay = createFleetReplayEngine(activeStore, { tickMs: 3000 });
      replayRef.current = replay;
      replay.start();
    }

    const stalenessClock = disableReplayInterval
      ? null
      : setInterval(() => setNowMs(Date.now()), 5000);

    return () => {
      if (stalenessClock) clearInterval(stalenessClock);
      replayRef.current?.stop();
      replayRef.current = null;
    };
  }, [activeStore, currentPath, disableReplayInterval]);

  // Optional weather hydration (injectable for deterministic tests)
  useEffect(() => {
    if (!weatherFetcher) return;
    let cancelled = false;
    weatherFetcher()
      .then((nextWeather) => {
        if (!cancelled) {
          setWeather(nextWeather);
        }
      })
      .catch(() => {
        // Fallback weather already in state
      });
    return () => {
      cancelled = true;
    };
  }, [weatherFetcher]);

  // Browser history sync
  useEffect(() => {
    const onPopState = () => {
      setCurrentPath(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback(
    (path: AppView) => {
      setCurrentPath(path);
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        if (roomId) {
          params.set('room', roomId);
        }
        const query = params.toString();
        const nextUrl = query ? `${path}?${query}` : path;
        if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
          window.history.pushState({}, '', nextUrl);
        }
      }
    },
    [roomId]
  );

  const joinPairingRoom = useCallback(
    (roomCode: string) => {
      const clean = sanitizeRoomId(roomCode);
      if (!clean) return;
      setRoomId(clean);

      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        params.set('room', clean);
        window.history.replaceState(
          {},
          '',
          `${window.location.pathname}?${params.toString()}`
        );
      }

      if (ownsStoreRef.current) {
        const nextStore = createTelemetryStore({
          roomId: clean,
          firebaseConfig: resolvedFirebaseConfig,
          firestoreTransport,
        });
        setActiveStore(nextStore);
      }
    },
    [firestoreTransport, resolvedFirebaseConfig]
  );

  const leavePairingRoom = useCallback(() => {
    setRoomId(null);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.delete('room');
      const query = params.toString();
      window.history.replaceState(
        {},
        '',
        query ? `${window.location.pathname}?${query}` : window.location.pathname
      );
    }
    if (ownsStoreRef.current) {
      setActiveStore(createTelemetryStore());
    }
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const toggleLanguageMode = useCallback(() => {
    setLanguageMode((prev) => (prev === 'en' ? 'en-ur' : 'en'));
  }, []);

  const resetDemo = useCallback(() => {
    storeRef.current.triggerReset(Date.now());
    replayRef.current?.reset(Date.now());
    setHighlightedCorridors([]);
    setNowMs(Date.now());
  }, []);

  const dispatchReliefBus = useCallback((routeId: CorridorId) => {
    return storeRef.current.dispatchReliefBus(routeId, Date.now());
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      store: activeStore,
      buses,
      control,
      roomId,
      syncMode,
      isFirebaseReady,
      joinPairingRoom,
      leavePairingRoom,
      theme,
      setTheme,
      toggleTheme,
      languageMode,
      setLanguageMode,
      toggleLanguageMode,
      currentPath,
      navigate,
      weather,
      roadDistanceFetcher,
      chatFetcher,
      personDetectorLoader: personDetectorLoader ?? defaultPersonDetectorLoader,
      mediaDevicesProvider:
        mediaDevicesProvider ??
        (typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined),
      geolocationProvider:
        geolocationProvider ??
        (typeof navigator !== 'undefined' ? navigator.geolocation : undefined),
      commuterTab,
      setCommuterTab,
      selectedStopId,
      setSelectedStopId,
      directionFilter,
      setDirectionFilter,
      originId,
      setOriginId,
      destinationId,
      setDestinationId,
      originPlaceOverride,
      destinationPlaceOverride,
      setDynamicOrigin,
      setDynamicDestination,
      selectedBusId,
      setSelectedBusId,
      highlightedCorridors,
      setHighlightedCorridors,
      highlightedStops,
      setHighlightedStops,
      resetDemo,
      dispatchReliefBus,
      pairModalOpen,
      setPairModalOpen,
      nowMs,
    }),
    [
      activeStore,
      buses,
      control,
      roomId,
      syncMode,
      isFirebaseReady,
      joinPairingRoom,
      leavePairingRoom,
      theme,
      setTheme,
      toggleTheme,
      languageMode,
      toggleLanguageMode,
      currentPath,
      navigate,
      weather,
      roadDistanceFetcher,
      chatFetcher,
      personDetectorLoader,
      mediaDevicesProvider,
      geolocationProvider,
      commuterTab,
      selectedStopId,
      directionFilter,
      originId,
      setOriginId,
      destinationId,
      setDestinationId,
      originPlaceOverride,
      destinationPlaceOverride,
      setDynamicOrigin,
      setDynamicDestination,
      selectedBusId,
      highlightedCorridors,
      highlightedStops,
      resetDemo,
      dispatchReliefBus,
      pairModalOpen,
      nowMs,
    ]
  );

  return <AppContext value={value}>{children}</AppContext>;
}

export function useApp(): AppContextValue {
  const ctx = use(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside <AppProvider>');
  }
  return ctx;
}
