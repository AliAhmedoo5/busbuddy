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
import { createFleetReplayEngine, type FleetReplayEngine } from '../store/fleetReplay';
import { createLocalTelemetryStore } from '../store/telemetryStore';
import {
  createLazyCocoSsdLoader,
  type PersonDetectorLoader,
} from '../services/visionDetector';

export interface MediaDevicesLike {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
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
  if (pathname === '/sensor' || pathname === '/control' || pathname === '/demo') {
    return pathname;
  }
  return '/';
}

const AppContext = createContext<AppContextValue | null>(null);

export interface AppProviderProps {
  children: ReactNode;
  store?: TelemetryStore;
  initialPath?: AppView;
  initialTheme?: ThemeMode;
  initialWeather?: WeatherState;
  weatherFetcher?: WeatherFetcher;
  roadDistanceFetcher?: RoadDistanceFetcher;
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
  initialTheme = 'dark',
  initialWeather,
  weatherFetcher,
  roadDistanceFetcher,
  personDetectorLoader,
  mediaDevicesProvider,
  geolocationProvider,
  disableReplayInterval = false,
}: AppProviderProps) {
  const ownsStoreRef = useRef(!injectedStore);
  const storeRef = useRef<TelemetryStore>(
    injectedStore ?? createLocalTelemetryStore()
  );
  const replayRef = useRef<FleetReplayEngine | null>(null);

  const [buses, setBuses] = useState<TelemetryPacket[]>(() =>
    storeRef.current.getBuses()
  );
  const [control, setControl] = useState<ControlState>(() =>
    storeRef.current.getControlState()
  );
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
  const [originId, setOriginId] = useState<string>('naya-nazimabad');
  const [destinationId, setDestinationId] = useState<string>('zaitoon-ashraf-it-park');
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

  // Subscribe to TelemetryStore & start persistent 4-bus fleet replay
  useEffect(() => {
    const store = storeRef.current;
    const unsubscribe = store.subscribe((snapshot) => {
      setBuses(snapshot.buses);
      setControl(snapshot.control);
      setNowMs(Date.now());
    });

    if (!disableReplayInterval) {
      const replay = createFleetReplayEngine(store, { tickMs: 3000 });
      replayRef.current = replay;
      replay.start();
    }

    return () => {
      unsubscribe();
      replayRef.current?.stop();
      if (ownsStoreRef.current) {
        store.dispose();
      }
    };
  }, [disableReplayInterval]);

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

  const navigate = useCallback((path: AppView) => {
    setCurrentPath(path);
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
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
      store: storeRef.current,
      buses,
      control,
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
      buses,
      control,
      theme,
      setTheme,
      toggleTheme,
      languageMode,
      toggleLanguageMode,
      currentPath,
      navigate,
      weather,
      roadDistanceFetcher,
      personDetectorLoader,
      mediaDevicesProvider,
      geolocationProvider,
      commuterTab,
      selectedStopId,
      directionFilter,
      originId,
      destinationId,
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
