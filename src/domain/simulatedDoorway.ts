import type { CentroidDetection, TripwireOrientation } from './doorwayCounter';

export type SimFlowPreset = 'normal' | 'rush-hour' | 'alighting';

export interface SimActor {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  intent: 'in' | 'out';
  radius: number;
}

export interface SimulatedDoorway {
  step(deltaMs: number): SimActor[];
  getActors(): SimActor[];
  setPreset(preset: SimFlowPreset): void;
  getPreset(): SimFlowPreset;
  setOrientation(orientation: TripwireOrientation): void;
  setPaused(paused: boolean): void;
  isPaused(): boolean;
  reset(): void;
}

const PRESET_CONFIG: Record<SimFlowPreset, { spawnMs: number; inProb: number; speed: number }> = {
  normal: { spawnMs: 1400, inProb: 0.52, speed: 0.28 },
  'rush-hour': { spawnMs: 650, inProb: 0.85, speed: 0.36 },
  alighting: { spawnMs: 750, inProb: 0.15, speed: 0.34 },
};

export function toCentroidDetections(actors: SimActor[]): CentroidDetection[] {
  return actors.map((actor) => ({
    x: actor.x,
    y: actor.y,
    score: 0.94,
    bbox: [
      Math.max(0, actor.x - actor.radius),
      Math.max(0, actor.y - actor.radius * 1.3),
      Math.min(1, actor.radius * 2),
      Math.min(1, actor.radius * 2.6),
    ],
  }));
}

export function createSimulatedDoorway(
  options: { preset?: SimFlowPreset; orientation?: TripwireOrientation } = {}
): SimulatedDoorway {
  let preset: SimFlowPreset = options.preset ?? 'normal';
  let orientation: TripwireOrientation = options.orientation ?? 'horizontal';
  let paused = false;
  let actors: SimActor[] = [];
  let nextId = 1;
  let spawnAccumMs = PRESET_CONFIG[preset].spawnMs * 0.7;

  const spawnActor = () => {
    const cfg = PRESET_CONFIG[preset];
    // Deterministic alternating sequence biased by preset inProb so tests & demos are steady
    const seq = nextId % 20;
    const isIn = seq / 20 < cfg.inProb;
    const intent: 'in' | 'out' = isIn ? 'in' : 'out';
    const laneOffset = 0.24 + ((nextId * 0.19) % 0.52);

    const speed = cfg.speed;
    if (orientation === 'horizontal') {
      actors.push({
        id: nextId++,
        x: laneOffset,
        y: isIn ? 0.92 : 0.08,
        vx: 0,
        vy: isIn ? -speed : speed,
        intent,
        radius: 0.045,
      });
    } else {
      actors.push({
        id: nextId++,
        x: isIn ? 0.92 : 0.08,
        y: laneOffset,
        vx: isIn ? -speed : speed,
        vy: 0,
        intent,
        radius: 0.045,
      });
    }
  };

  return {
    step(deltaMs: number): SimActor[] {
      if (paused || deltaMs <= 0) {
        return actors.map((a) => ({ ...a }));
      }
      const dtSec = Math.min(deltaMs, 1000) / 1000;
      spawnAccumMs += deltaMs;

      const cfg = PRESET_CONFIG[preset];
      while (spawnAccumMs >= cfg.spawnMs && actors.length < 8) {
        spawnAccumMs -= cfg.spawnMs;
        spawnActor();
      }

      actors = actors
        .map((a) => ({
          ...a,
          x: a.x + a.vx * dtSec,
          y: a.y + a.vy * dtSec,
        }))
        .filter((a) => a.x >= 0.02 && a.x <= 0.98 && a.y >= 0.02 && a.y <= 0.98);

      return actors.map((a) => ({ ...a }));
    },

    getActors() {
      return actors.map((a) => ({ ...a }));
    },

    setPreset(next: SimFlowPreset) {
      preset = next;
    },

    getPreset() {
      return preset;
    },

    setOrientation(next: TripwireOrientation) {
      if (orientation === next) return;
      orientation = next;
      actors = [];
      spawnAccumMs = PRESET_CONFIG[preset].spawnMs * 0.8;
    },

    setPaused(next: boolean) {
      paused = next;
    },

    isPaused() {
      return paused;
    },

    reset() {
      actors = [];
      spawnAccumMs = PRESET_CONFIG[preset].spawnMs * 0.8;
    },
  };
}
