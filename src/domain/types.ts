export type CorridorId = 'GL' | 'R1' | 'R2' | 'R3' | 'R4' | 'R9';

export type FleetType = 'green-line' | 'pbs';

export type Direction = 'outbound' | 'inbound';

export type GpsSource = 'route-replay' | 'real-gps' | 'indoor-speed-only';

export type TelemetrySource = 'live-sensor' | 'demo-replay' | 'scheduled';

export type CountingMode = 'doorway';

export type CrowdTierId =
  | 'seats-free'
  | 'standing-room'
  | 'crowded'
  | 'packed-overloaded';

export type VerdictType = 'WAIT' | 'BORDERLINE' | 'SWITCH';

export type AppView = '/' | '/sensor' | '/control' | '/demo';

export type ThemeMode = 'dark' | 'light';

export type LanguageMode = 'en' | 'en-ur';

export type DirectionFilter = 'all' | 'outbound' | 'inbound';

export type CommuterTab = 'stop' | 'plan';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface FleetSpec {
  fleetType: FleetType;
  label: string;
  vehicleReference: string;
  seatedCapacity: number;
  standingCapacity: number;
  maxCapacity: number;
  overloadClamp: number;
}

export interface Stop {
  id: string;
  name: string;
  urduName: string;
  lat: number;
  lng: number;
  transferCorridors: CorridorId[];
  aliases: string[];
}

export interface Corridor {
  id: CorridorId;
  name: string;
  shortName: string;
  fleetType: FleetType;
  color: string;
  badgeColor: string;
  hasPinkBus: boolean;
  outboundTerminal: string;
  inboundTerminal: string;
  peakHeadwayMin: number;
  offPeakHeadwayMin: number;
  stops: string[];
}

export interface Landmark {
  id: string;
  name: string;
  urduName: string;
  lat: number;
  lng: number;
  nearestStopId: string;
  feederDistanceKm: number;
  aliases: string[];
}

export interface TelemetryPacket {
  busId: string;
  routeId: CorridorId;
  routeName: string;
  fleetType: FleetType;
  direction: Direction;
  destinationLabel: string;
  lat: number;
  lng: number;
  speedKmh: number;
  gpsSource: GpsSource;
  boardedCount: number;
  alightedCount: number;
  occupancy: number;
  seatedCapacity: number;
  maxCapacity: number;
  countingMode: CountingMode;
  fps: number;
  source: TelemetrySource;
  timestamp: number;
}

export interface ControlState {
  resetEpoch: number;
  reliefBuses: string[];
}

export interface StoreSnapshot {
  buses: TelemetryPacket[];
  control: ControlState;
}

export interface TelemetryStore {
  mode: 'local' | 'firebase';
  roomId?: string;
  getBuses(): TelemetryPacket[];
  getBus(busId: string): TelemetryPacket | undefined;
  getControlState(): ControlState;
  publishBus(packet: TelemetryPacket): void;
  dispatchReliefBus(routeId: CorridorId, nowMs?: number): TelemetryPacket | null;
  triggerReset(nowMs?: number): void;
  subscribe(listener: (snapshot: StoreSnapshot) => void): () => void;
  dispose(): void;
}

export interface WeatherState {
  city: string;
  temperatureC: number;
  precipitationMm: number;
  conditionLabel: string;
  rainBufferMin: number;
  isFallback: boolean;
  updatedAt: number;
}

export interface CrowdTierInfo {
  id: CrowdTierId;
  label: string;
  displayLabel: string;
  severity: 0 | 1 | 2 | 3;
  color: string;
  isOverloaded: boolean;
  overloadBy: number;
  fillRatio: number;
}

export interface FreshnessInfo {
  source: TelemetrySource;
  label: string;
  isLiveVerified: boolean;
  ageSeconds: number;
}

export interface ArrivalItem {
  id: string;
  busId: string;
  routeId: CorridorId;
  routeName: string;
  fleetType: FleetType;
  hasPinkBus: boolean;
  direction: Direction;
  destinationLabel: string;
  stopId: string;
  stopName: string;
  distanceKm: number;
  etaSeconds: number;
  etaMinutes: number;
  ledText: string;
  isAtStop: boolean;
  atStopLabel: string | null;
  speedKmh: number;
  occupancy: number;
  seatedCapacity: number;
  maxCapacity: number;
  crowdTier: CrowdTierInfo;
  freshness: FreshnessInfo;
  gpsSource: GpsSource;
  isScheduledOnly: boolean;
}

export interface FeederLeg {
  kind: 'origin' | 'destination';
  placeName: string;
  stopId: string;
  stopName: string;
  distanceKm: number;
  mode: 'walk' | 'rickshaw';
  durationMin: number;
  farePkr: number;
}

export interface BusLeg {
  routeId: CorridorId;
  routeName: string;
  fleetType: FleetType;
  hasPinkBus: boolean;
  fromStopId: string;
  toStopId: string;
  direction: Direction;
  destinationLabel: string;
  distanceKm: number;
  waitMin: number;
  rideMin: number;
  farePkr: number;
  crowdTier: CrowdTierInfo;
  occupancy: number;
  maxCapacity: number;
  freshness: FreshnessInfo;
  busId: string;
}

export interface TripOption {
  id: string;
  originName: string;
  destinationName: string;
  originStopId: string;
  destinationStopId: string;
  transferStopId: string | null;
  originFeeder: FeederLeg | null;
  destinationFeeder: FeederLeg | null;
  legs: BusLeg[];
  transferTimeMin: number;
  totalWaitMin: number;
  totalRideMin: number;
  totalDurationMin: number;
  totalBusFarePkr: number;
  totalFeederFarePkr: number;
  totalCostPkr: number;
  worstCrowdTier: CrowdTierInfo;
}

export interface FairRickshawEstimate {
  distanceKm: number;
  source: 'osrm' | 'haversine-fallback';
  isPeakHour: boolean;
  isRaining: boolean;
  multiplier: number;
  lowPkr: number;
  highPkr: number;
  midpointPkr: number;
  breakdownLine: string;
}

export interface VerdictResult {
  type: VerdictType;
  headline: string;
  detail: string;
  pkrSavedVsRickshaw: number;
  recommendedAction: string;
}

export type FleetAlertType = 'overcrowding' | 'bus-bunching' | 'stale-sensor';

export type FleetAlertSeverity = 'critical' | 'warning' | 'info';

export interface FleetAlert {
  id: string;
  type: FleetAlertType;
  severity: FleetAlertSeverity;
  routeId: CorridorId;
  busIds: string[];
  title: string;
  description: string;
  recommendation: string;
  distanceMeters?: number;
  trailingBusId?: string;
  staleSeconds?: number;
  canDispatchRelief?: boolean;
  reliefBusId?: string;
}

export interface FleetKpis {
  activeBusesCount: number;
  staleBusesCount: number;
  totalFleetCount: number;
  totalLiveRiders: number;
  openAlertsCount: number;
  criticalAlertsCount: number;
  bunchingAlertsCount: number;
  staleAlertsCount: number;
  corridorHealthPct: number;
}
