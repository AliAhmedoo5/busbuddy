import { GoogleGenAI, Type, createPartFromBase64 } from '@google/genai';
import {
  MAX_AUDIO_DURATION_SEC,
  buildCompactPlaceDictionary,
  computeDeterministicTelegraphReply,
  detectAssistantLanguage,
  extractActionDeterministically,
  sanitizeExtractedAction,
  type AssistantLanguage,
  type ChatRequestPayload,
  type ChatResponsePayload,
  type ExtractedAssistantAction,
} from '../domain/assistantEngine.js';
import { createInitialFleetPackets } from '../store/fleetReplay.js';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_MAX_OUTPUT_TOKENS = 120;
export const GEMINI_TIMEOUT_MS = 6000;
export const GEMINI_AUDIO_TIMEOUT_MS = 14_000;
export const MAX_AUDIO_BASE64_LENGTH = 1_800_000;
export const MAX_REQUEST_BODY_BYTES = 2_400_000;

export interface GenAiClientLike {
  models: {
    generateContent(params: Record<string, unknown>): Promise<{ text?: string }>;
  };
}

export interface ChatHandlerDeps {
  apiKey?: string | null;
  timeoutMs?: number;
  genAiClient?: GenAiClientLike;
  createGenAiClient?: (apiKey: string) => GenAiClientLike;
}

export interface NodeLikeRequest {
  method?: string;
  body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<string | Uint8Array>;
}

export interface NodeLikeResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(chunk?: string): void;
}

function readEnvVar(key: string): string | undefined {
  const g = globalThis as {
    process?: { env?: Record<string, string | undefined> };
  };
  return g.process?.env?.[key];
}

export function normalizeAudioMimeType(
  rawMime: string
):
  | 'audio/webm'
  | 'audio/mp4'
  | 'audio/ogg'
  | 'audio/wav'
  | 'audio/mpeg'
  | 'audio/mp3'
  | 'audio/aac'
  | 'audio/m4a'
  | null {
  const base = rawMime.split(';')[0]?.trim().toLowerCase();
  if (!base) return null;
  if (
    base === 'audio/webm' ||
    base === 'audio/mp4' ||
    base === 'audio/ogg' ||
    base === 'audio/wav' ||
    base === 'audio/mpeg' ||
    base === 'audio/mp3' ||
    base === 'audio/aac' ||
    base === 'audio/m4a'
  ) {
    return base;
  }
  if (base === 'video/webm') return 'audio/webm';
  if (base === 'audio/x-m4a' || base === 'audio/mp4a-latm') return 'audio/mp4';
  if (base === 'audio/opus') return 'audio/ogg';
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  return null;
}

function classifyFallbackReason(
  error: unknown
): 'rate-limit' | 'timeout' | 'error' {
  const status = (error as { status?: number })?.status;
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : String(error);
  if (
    status === 429 ||
    /\b429\b|rate.?limit|resource.?exhausted/i.test(message)
  ) {
    return 'rate-limit';
  }
  if (name === 'AbortError' || /timeout/i.test(message)) {
    return 'timeout';
  }
  return 'error';
}

function isValidLanguage(value: unknown): value is AssistantLanguage {
  return value === 'en' || value === 'ur-roman' || value === 'ur';
}

const PLACE_REF_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    lat: { type: Type.NUMBER },
    lng: { type: Type.NUMBER },
  },
  required: ['name', 'lat', 'lng'],
};

const RESPONSE_JSON_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    action: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          enum: ['stop', 'plan', 'bus-status', 'unknown'],
        },
        originId: { type: Type.STRING },
        destinationId: { type: Type.STRING },
        stopId: { type: Type.STRING },
        originPlace: PLACE_REF_SCHEMA,
        destinationPlace: PLACE_REF_SCHEMA,
        locationPlace: PLACE_REF_SCHEMA,
        routeId: {
          type: Type.STRING,
          enum: ['GL', 'R1', 'R2', 'R3', 'R4', 'R9'],
        },
        maxBudgetPkr: { type: Type.NUMBER },
      },
      required: ['mode'],
    },
    language: {
      type: Type.STRING,
      enum: ['en', 'ur-roman', 'ur'],
    },
  },
  required: ['action', 'language'],
};

function runFallback(params: {
  text: string;
  selectedStopId: string;
  buses: ReturnType<typeof createInitialFleetPackets>;
  rainBufferMin: number;
  nowMs: number;
  reason: 'missing-key' | 'rate-limit' | 'timeout' | 'error';
  hasAudio?: boolean;
}): ChatResponsePayload {
  if (params.hasAudio && !params.text.trim()) {
    const reply =
      params.reason === 'timeout'
        ? 'Voice request timed out. Tap mic to retry or type your question.'
        : params.reason === 'rate-limit'
          ? 'Voice assistant busy right now. Please retry shortly or type your question.'
          : params.reason === 'missing-key'
            ? 'Voice transcription needs GEMINI_API_KEY configured. Type your question instead.'
            : 'Could not process voice audio. Speak clearly and retry, or type your question.';
    return {
      reply,
      language: 'en',
      action: { mode: 'unknown' },
      source: 'fallback',
      fallbackReason: params.reason,
    };
  }

  const language = detectAssistantLanguage(params.text);
  const action = extractActionDeterministically(params.text, params.selectedStopId);
  const { reply, resolvedAction } = computeDeterministicTelegraphReply({
    action,
    language,
    buses: params.buses,
    rainBufferMin: params.rainBufferMin,
    nowMs: params.nowMs,
  });

  return {
    reply,
    language,
    action: resolvedAction,
    source: 'fallback',
    fallbackReason: params.reason,
  };
}

export async function handleChatRequest(
  payload: ChatRequestPayload,
  deps: ChatHandlerDeps = {}
): Promise<ChatResponsePayload> {
  const nowMs = payload.nowMs ?? Date.now();
  const text = typeof payload.text === 'string' ? payload.text.trim() : '';
  const selectedStopId = payload.selectedStopId ?? 'baloch-colony';
  const rainBufferMin = payload.weather?.rainBufferMin ?? 0;
  const buses =
    Array.isArray(payload.buses) && payload.buses.length > 0
      ? payload.buses
      : createInitialFleetPackets(nowMs);

  let audioPart: ReturnType<typeof createPartFromBase64> | null = null;
  if (payload.audio) {
    const normalizedMime = normalizeAudioMimeType(payload.audio.mimeType ?? '');
    const durationSec = payload.audio.durationSec ?? 0;
    if (
      !normalizedMime ||
      !payload.audio.base64 ||
      payload.audio.base64.length > MAX_AUDIO_BASE64_LENGTH ||
      !Number.isFinite(durationSec) ||
      durationSec < 0 ||
      durationSec > MAX_AUDIO_DURATION_SEC + 0.5
    ) {
      return runFallback({
        text,
        selectedStopId,
        buses,
        rainBufferMin,
        nowMs,
        reason: 'error',
        hasAudio: true,
      });
    }
    audioPart = createPartFromBase64(payload.audio.base64, normalizedMime);
  }

  const apiKey =
    deps.apiKey !== undefined ? deps.apiKey : readEnvVar('GEMINI_API_KEY');
  if (!apiKey && !deps.genAiClient) {
    return runFallback({
      text,
      selectedStopId,
      buses,
      rainBufferMin,
      nowMs,
      reason: 'missing-key',
      hasAudio: Boolean(audioPart),
    });
  }

  const client: GenAiClientLike =
    deps.genAiClient ??
    (deps.createGenAiClient
      ? deps.createGenAiClient(apiKey as string)
      : (new GoogleGenAI({ apiKey: apiKey as string }) as unknown as GenAiClientLike));

  const timeoutMs =
    deps.timeoutMs ?? (audioPart ? GEMINI_AUDIO_TIMEOUT_MS : GEMINI_TIMEOUT_MS);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const dictionary = buildCompactPlaceDictionary();
  const instruction = [
    'Extract Karachi transit query intent and language as strict JSON only.',
    'Do NOT invent bus ETAs, occupancy, or fares.',
    'If origin, destination, or location is not in STOPS/LANDMARKS, return its Karachi place name and approximate Karachi coordinates (lat, lng) in originPlace/destinationPlace/locationPlace so the server resolves the nearest bus stop.',
    'Language values: "en" (English), "ur-roman" (Roman Urdu), "ur" (Urdu script).',
    dictionary,
  ].join('\n');

  const contents: unknown[] = [instruction];
  if (text) contents.push(`User text: ${text}`);
  if (audioPart) contents.push(audioPart);

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Gemini request timeout'));
      }, timeoutMs);
    });

    const response = await Promise.race([
      client.models.generateContent({
        model: GEMINI_MODEL,
        contents,
        config: {
          maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
          temperature: 0,
          responseMimeType: 'application/json',
          responseJsonSchema: RESPONSE_JSON_SCHEMA,
          abortSignal: controller.signal,
        },
      }),
      timeoutPromise,
    ]);

    const rawText = response?.text?.trim() ?? '';
    const parsed = JSON.parse(rawText) as {
      action?: Partial<ExtractedAssistantAction>;
      language?: unknown;
    };

    const language: AssistantLanguage = isValidLanguage(parsed.language)
      ? parsed.language
      : detectAssistantLanguage(text);
    const sanitized = sanitizeExtractedAction(parsed.action, text, selectedStopId);
    const { reply, resolvedAction } = computeDeterministicTelegraphReply({
      action: sanitized,
      language,
      buses,
      rainBufferMin,
      nowMs,
    });

    return {
      reply,
      language,
      action: resolvedAction,
      source: 'gemini',
    };
  } catch (error) {
    return runFallback({
      text,
      selectedStopId,
      buses,
      rainBufferMin,
      nowMs,
      reason: classifyFallbackReason(error),
      hasAudio: Boolean(audioPart),
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function readJsonBody(req: NodeLikeRequest): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      return JSON.parse(req.body);
    }
    return req.body;
  }

  if (typeof req[Symbol.asyncIterator] === 'function') {
    const chunks: string[] = [];
    const decoder = new TextDecoder();
    let totalBytes = 0;
    for await (const chunk of req as AsyncIterable<string | Uint8Array>) {
      totalBytes += typeof chunk === 'string' ? chunk.length : chunk.byteLength;
      if (totalBytes > MAX_REQUEST_BODY_BYTES) {
        throw new Error('Request body too large');
      }
      chunks.push(typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }));
    }
    const raw = chunks.join('').trim();
    if (!raw) return {};
    return JSON.parse(raw);
  }

  return {};
}

export async function handleNodeChatRequest(
  req: NodeLikeRequest,
  res: NodeLikeResponse,
  deps: ChatHandlerDeps = {}
): Promise<void> {
  res.setHeader('Content-Type', 'application/json');

  if ((req.method ?? 'GET').toUpperCase() !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    return;
  }

  let body: ChatRequestPayload;
  try {
    const parsed = await readJsonBody(req);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Expected JSON object');
    }
    body = parsed as ChatRequestPayload;
  } catch {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: 'Invalid JSON request body' }));
    return;
  }

  const result = await handleChatRequest(body, deps);
  res.statusCode = 200;
  res.end(JSON.stringify(result));
}
