import type { WeatherState } from '../domain/types';

export const KARACHI_WEATHER_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=24.8607&longitude=67.0011&current=temperature_2m,precipitation,weather_code';

export const DEFAULT_WEATHER: WeatherState = {
  city: 'Karachi',
  temperatureC: 29,
  precipitationMm: 0,
  conditionLabel: 'Clear',
  rainBufferMin: 0,
  isFallback: true,
  updatedAt: 0,
};

export function computeRainBufferMin(precipitationMm: number): number {
  if (!Number.isFinite(precipitationMm) || precipitationMm <= 0) return 0;
  if (precipitationMm <= 2.0) return 3;
  return 6;
}

export async function fetchKarachiWeather(
  options: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    nowMs?: number;
  } = {}
): Promise<WeatherState> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 3000;
  const nowMs = options.nowMs ?? Date.now();

  if (typeof fetchImpl !== 'function') {
    return { ...DEFAULT_WEATHER, updatedAt: nowMs };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(KARACHI_WEATHER_URL, { signal: controller.signal });
    if (!res.ok) {
      return { ...DEFAULT_WEATHER, updatedAt: nowMs };
    }
    const data = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        precipitation?: number;
      };
    };
    const temperatureC = Number(data.current?.temperature_2m ?? 29);
    const precipitationMm = Math.max(0, Number(data.current?.precipitation ?? 0));
    const rainBufferMin = computeRainBufferMin(precipitationMm);
    const conditionLabel =
      rainBufferMin === 0 ? 'Clear' : rainBufferMin === 3 ? 'Light Rain' : 'Heavy Rain';

    return {
      city: 'Karachi',
      temperatureC: Number.isFinite(temperatureC) ? temperatureC : 29,
      precipitationMm,
      conditionLabel,
      rainBufferMin,
      isFallback: false,
      updatedAt: nowMs,
    };
  } catch {
    return { ...DEFAULT_WEATHER, updatedAt: nowMs };
  } finally {
    clearTimeout(timer);
  }
}
