import { describe, expect, it, vi } from 'vitest';
import {
  MAX_AUDIO_DURATION_SEC,
  MAX_TELEGRAPH_WORDS,
  countWords,
  detectAssistantLanguage,
  extractActionDeterministically,
} from '../../domain/assistantEngine';
import { createInitialFleetPackets } from '../../store/fleetReplay';
import {
  GEMINI_MAX_OUTPUT_TOKENS,
  GEMINI_MODEL,
  handleChatRequest,
  handleNodeChatRequest,
  normalizeAudioMimeType,
  type GenAiClientLike,
  type NodeLikeRequest,
  type NodeLikeResponse,
} from '../chatHandler';

const FIXED_NOW = Date.UTC(2026, 11, 25, 4, 0, 0); // 09:00 PKT Fri (peak hour)

function createMockRes() {
  let statusCode = 200;
  const headers: Record<string, string> = {};
  let body = '';
  const res: NodeLikeResponse = {
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    get statusCode() {
      return statusCode;
    },
    set statusCode(code: number) {
      statusCode = code;
    },
    end(chunk?: string) {
      if (chunk) body += chunk;
    },
  };
  return {
    res,
    getStatus: () => statusCode,
    getHeaders: () => headers,
    getBody: () => body,
    getJson: () => JSON.parse(body),
  };
}

describe('assistantEngine deterministic parsing & telegraph limits', () => {
  it('detects English, Roman Urdu, and Urdu script languages', () => {
    expect(detectAssistantLanguage('When does R2 arrive at Baloch Colony?')).toBe('en');
    expect(detectAssistantLanguage('R2 kitni bhari hai?')).toBe('ur-roman');
    expect(detectAssistantLanguage('نیا ناظم آباد سے زیتون اشرف آئی ٹی پارک')).toBe('ur');
  });

  it('extracts plan, stop, bus-status, and budget deterministically without false substring matches', () => {
    const plan = extractActionDeterministically(
      'Naya Nazimabad se Zaitoon Ashraf IT Park jana hai under 150'
    );
    expect(plan.mode).toBe('plan');
    expect(plan.originId).toBe('naya-nazimabad');
    expect(plan.destinationId).toBe('zaitoon-ashraf-it-park');
    expect(plan.maxBudgetPkr).toBe(150);

    // Ensure "ku" / "nn" / "ned" / "iba" do not false-match inside regular English words
    const noFalse = extractActionDeterministically('Can I find a running bus soon?');
    expect(noFalse.mode).toBe('stop');
    expect(noFalse.originId).toBeUndefined();
    expect(noFalse.destinationId).toBeUndefined();

    const r2 = extractActionDeterministically('R2 kitni bhari hai?');
    expect(r2.mode).toBe('bus-status');
    expect(r2.routeId).toBe('R2');
  });
});

describe('/api/chat handler seam (#09)', () => {
  it('makes a single gemini-3.5-flash-lite round trip with maxOutputTokens=120 and computes deterministic <=35-word reply', async () => {
    const buses = createInitialFleetPackets(FIXED_NOW);
    const generateContent = vi.fn(async () => ({
      text: JSON.stringify({
        action: {
          mode: 'plan',
          originId: 'naya-nazimabad',
          destinationId: 'zaitoon-ashraf-it-park',
          maxBudgetPkr: 300,
        },
        language: 'ur-roman',
      }),
    }));
    const client: GenAiClientLike = { models: { generateContent } };

    const result = await handleChatRequest(
      {
        text: 'Naya Nazimabad se Zaitoon Ashraf IT Park jana hai',
        buses,
        weather: { rainBufferMin: 0, conditionLabel: 'Clear' },
        nowMs: FIXED_NOW,
      },
      { genAiClient: client, apiKey: 'test-key' }
    );

    expect(generateContent).toHaveBeenCalledTimes(1);
    const callArg = (generateContent.mock.calls as unknown[][])[0][0] as {
      model: string;
      config: { maxOutputTokens: number; responseMimeType: string; responseJsonSchema: unknown };
    };
    expect(callArg.model).toBe(GEMINI_MODEL);
    expect(callArg.config.maxOutputTokens).toBe(GEMINI_MAX_OUTPUT_TOKENS);
    expect(callArg.config.responseMimeType).toBe('application/json');
    expect(callArg.config.responseJsonSchema).toBeTruthy();

    expect(result.source).toBe('gemini');
    expect(result.language).toBe('ur-roman');
    expect(result.action.mode).toBe('plan');
    expect(result.action.originId).toBe('naya-nazimabad');
    expect(result.action.destinationId).toBe('zaitoon-ashraf-it-park');
    expect(countWords(result.reply)).toBeLessThanOrEqual(MAX_TELEGRAPH_WORDS);
    expect(result.reply).toMatch(/Rs\.\s*\d+/);
    expect(result.reply).toMatch(/WAIT|BORDERLINE|SWITCH/);
  });

  it('passes base64 audio inlineData (audio/webm and audio/mp4) in a single round trip', async () => {
    const buses = createInitialFleetPackets(FIXED_NOW);
    const generateContent = vi.fn(async () => ({
      text: JSON.stringify({
        action: { mode: 'bus-status', routeId: 'R2', stopId: 'baloch-colony' },
        language: 'ur-roman',
      }),
    }));

    for (const mimeType of ['audio/webm;codecs=opus', 'audio/mp4']) {
      generateContent.mockClear();
      const result = await handleChatRequest(
        {
          audio: { base64: 'AAAA', mimeType, durationSec: 5 },
          buses,
          selectedStopId: 'baloch-colony',
          nowMs: FIXED_NOW,
        },
        { genAiClient: { models: { generateContent } }, apiKey: 'test-key' }
      );

      expect(generateContent).toHaveBeenCalledTimes(1);
      const callArg = (generateContent.mock.calls as unknown[][])[0][0] as {
        contents: Array<{ inlineData?: { data: string; mimeType: string } }>;
      };
      const inlinePart = callArg.contents.find(
        (p) => typeof p === 'object' && p !== null && 'inlineData' in p
      );
      expect(inlinePart?.inlineData?.data).toBe('AAAA');
      expect(inlinePart?.inlineData?.mimeType).toBe(
        mimeType.startsWith('audio/mp4') ? 'audio/mp4' : 'audio/webm'
      );
      expect(result.source).toBe('gemini');
      expect(result.action.routeId).toBe('R2');
      expect(countWords(result.reply)).toBeLessThanOrEqual(MAX_TELEGRAPH_WORDS);
    }
  });

  it('enforces the 12s audio cap cleanly via deterministic fallback', async () => {
    const generateContent = vi.fn();
    const result = await handleChatRequest(
      {
        audio: {
          base64: 'AAAA',
          mimeType: 'audio/webm',
          durationSec: MAX_AUDIO_DURATION_SEC + 5,
        },
        text: 'R2 kitni bhari hai?',
        buses: createInitialFleetPackets(FIXED_NOW),
        nowMs: FIXED_NOW,
      },
      { genAiClient: { models: { generateContent } }, apiKey: 'test-key' }
    );

    expect(generateContent).not.toHaveBeenCalled();
    expect(result.source).toBe('fallback');
    expect(result.fallbackReason).toBe('error');
    expect(countWords(result.reply)).toBeLessThanOrEqual(MAX_TELEGRAPH_WORDS);
  });

  it('falls back instantly without Gemini when GEMINI_API_KEY is missing (EN, Roman Urdu, Urdu script)', async () => {
    const buses = createInitialFleetPackets(FIXED_NOW);
    const queries: Array<{ text: string; expectedLang: 'en' | 'ur-roman' | 'ur' }> = [
      { text: 'When is the next bus at Baloch Colony?', expectedLang: 'en' },
      { text: 'Naya Nazimabad se Zaitoon Ashraf IT Park jana hai', expectedLang: 'ur-roman' },
      { text: 'R2 kitni bhari hai?', expectedLang: 'ur-roman' },
      { text: 'نیا ناظم آباد سے زیتون اشرف آئی ٹی پارک', expectedLang: 'ur' },
    ];

    for (const q of queries) {
      const result = await handleChatRequest(
        { text: q.text, buses, selectedStopId: 'baloch-colony', nowMs: FIXED_NOW },
        { apiKey: null }
      );
      expect(result.source).toBe('fallback');
      expect(result.fallbackReason).toBe('missing-key');
      expect(result.language).toBe(q.expectedLang);
      expect(countWords(result.reply)).toBeLessThanOrEqual(MAX_TELEGRAPH_WORDS);
      expect(result.reply.length).toBeGreaterThan(8);
    }
  });

  it('falls back instantly on 429 rate-limit errors', async () => {
    const err429 = Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 });
    const generateContent = vi.fn(async () => {
      throw err429;
    });

    const result = await handleChatRequest(
      { text: 'R2 kitni bhari hai?', buses: createInitialFleetPackets(FIXED_NOW), nowMs: FIXED_NOW },
      { genAiClient: { models: { generateContent } }, apiKey: 'test-key' }
    );

    expect(result.source).toBe('fallback');
    expect(result.fallbackReason).toBe('rate-limit');
    expect(countWords(result.reply)).toBeLessThanOrEqual(MAX_TELEGRAPH_WORDS);
  });

  it('aborts and falls back when Gemini exceeds timeoutMs', async () => {
    const generateContent = vi.fn(
      () =>
        new Promise<{ text?: string }>(() => {
          // Never resolves to simulate stalled upstream call
        })
    );

    const result = await handleChatRequest(
      { text: 'Baloch Colony arrivals', buses: createInitialFleetPackets(FIXED_NOW), nowMs: FIXED_NOW },
      { genAiClient: { models: { generateContent } }, apiKey: 'test-key', timeoutMs: 50 }
    );

    expect(result.source).toBe('fallback');
    expect(result.fallbackReason).toBe('timeout');
    expect(countWords(result.reply)).toBeLessThanOrEqual(MAX_TELEGRAPH_WORDS);
  });

  it('handleNodeChatRequest handles 405 GET, 400 invalid JSON, and 200 POST', async () => {
    const getRes = createMockRes();
    await handleNodeChatRequest({ method: 'GET' } as NodeLikeRequest, getRes.res, { apiKey: null });
    expect(getRes.getStatus()).toBe(405);

    const badJsonRes = createMockRes();
    await handleNodeChatRequest(
      {
        method: 'POST',
        async *[Symbol.asyncIterator]() {
          yield '{not-json';
        },
      },
      badJsonRes.res,
      { apiKey: null }
    );
    expect(badJsonRes.getStatus()).toBe(400);

    const okRes = createMockRes();
    await handleNodeChatRequest(
      {
        method: 'POST',
        body: { text: 'R2 kitni bhari hai?', buses: createInitialFleetPackets(FIXED_NOW), nowMs: FIXED_NOW },
      },
      okRes.res,
      { apiKey: null }
    );
    expect(okRes.getStatus()).toBe(200);
    const json = okRes.getJson();
    expect(json.source).toBe('fallback');
    expect(json.action.routeId).toBe('R2');
  });

  it('normalizes extended audio MIME types and browser aliases', () => {
    expect(normalizeAudioMimeType('audio/ogg;codecs=opus')).toBe('audio/ogg');
    expect(normalizeAudioMimeType('audio/wav')).toBe('audio/wav');
    expect(normalizeAudioMimeType('audio/x-wav')).toBe('audio/wav');
    expect(normalizeAudioMimeType('audio/x-m4a')).toBe('audio/mp4');
    expect(normalizeAudioMimeType('video/webm;codecs=opus')).toBe('audio/webm');
    expect(normalizeAudioMimeType('audio/opus')).toBe('audio/ogg');
    expect(normalizeAudioMimeType('image/png')).toBeNull();
  });

  it('returns an honest voice retry reply when audio-only request times out or fails', async () => {
    const generateContent = vi.fn(
      () => new Promise<{ text?: string }>(() => {})
    );

    const timeoutResult = await handleChatRequest(
      {
        audio: { base64: 'AAAA', mimeType: 'audio/ogg;codecs=opus', durationSec: 3 },
        buses: createInitialFleetPackets(FIXED_NOW),
        selectedStopId: 'baloch-colony',
        nowMs: FIXED_NOW,
      },
      { genAiClient: { models: { generateContent } }, apiKey: 'test-key', timeoutMs: 30 }
    );

    expect(timeoutResult.source).toBe('fallback');
    expect(timeoutResult.fallbackReason).toBe('timeout');
    expect(timeoutResult.action.mode).toBe('unknown');
    expect(timeoutResult.reply).toMatch(/timed out/i);
    expect(timeoutResult.reply).not.toMatch(/Baloch Colony/i);
    expect(countWords(timeoutResult.reply)).toBeLessThanOrEqual(MAX_TELEGRAPH_WORDS);

    const errorResult = await handleChatRequest(
      {
        audio: { base64: 'AAAA', mimeType: 'audio/webm', durationSec: 2 },
        buses: createInitialFleetPackets(FIXED_NOW),
        selectedStopId: 'baloch-colony',
        nowMs: FIXED_NOW,
      },
      {
        genAiClient: {
          models: {
            generateContent: vi.fn(async () => {
              throw new Error('400 invalid audio');
            }),
          },
        },
        apiKey: 'test-key',
      }
    );

    expect(errorResult.source).toBe('fallback');
    expect(errorResult.action.mode).toBe('unknown');
    expect(errorResult.reply).toMatch(/Could not process voice audio/i);
    expect(errorResult.reply).not.toMatch(/Baloch Colony/i);
  });
});
