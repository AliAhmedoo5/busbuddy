import { getArrivalsForStop } from './arrivals.js';
import { CORRIDORS, CORRIDOR_LIST, LANDMARKS, STOPS } from './catalog.js';
import { classifyCrowdTier } from './crowdTier.js';
import { haversineKm } from './geo.js';
import {
  buildDynamicPlace,
  getAllPlaces,
  placeCoords,
  resolvePlace,
  type ResolvedPlace,
} from './placeResolver.js';
import { planTrip } from './routing.js';
import type { CorridorId, TelemetryPacket, WeatherState } from './types';
import { computeVerdict } from './verdict.js';
import { calculateFairRickshaw } from '../services/rickshaw.js';

export type AssistantLanguage = 'en' | 'ur-roman' | 'ur';

export type AssistantActionMode = 'stop' | 'plan' | 'bus-status' | 'unknown';

export interface DynamicPlaceRef {
  name: string;
  lat: number;
  lng: number;
  nearestStopId?: string;
  feederDistanceKm?: number;
}

export interface ExtractedAssistantAction {
  mode: AssistantActionMode;
  originId?: string;
  destinationId?: string;
  stopId?: string;
  routeId?: CorridorId;
  maxBudgetPkr?: number;
  originPlace?: DynamicPlaceRef;
  destinationPlace?: DynamicPlaceRef;
  locationPlace?: DynamicPlaceRef;
  originNearestStopId?: string;
  destinationNearestStopId?: string;
}

export interface ChatAudioPayload {
  base64: string;
  mimeType: string;
  durationSec?: number;
}

export interface ChatRequestPayload {
  text?: string;
  audio?: ChatAudioPayload;
  buses?: TelemetryPacket[];
  weather?: Pick<WeatherState, 'rainBufferMin' | 'conditionLabel'>;
  selectedStopId?: string;
  nowMs?: number;
}

export interface ChatResponsePayload {
  reply: string;
  language: AssistantLanguage;
  action: ExtractedAssistantAction;
  source: 'gemini' | 'fallback';
  fallbackReason?: 'missing-key' | 'rate-limit' | 'timeout' | 'error';
  transcript?: string;
}

export const MAX_TELEGRAPH_WORDS = 35;
export const MAX_AUDIO_DURATION_SEC = 12;

const URDU_SCRIPT_RE = /[\u0600-\u06FF]/;
const ROMAN_URDU_CUE_RE =
  /\b(se|say|tak|jana|jaana|kitni|kitna|bhari|khali|kahan|kab|aayegi|ayegi|rupay|kiraya|bhai|yaar|hain|hai|batao|bata|jagah|sasta|jaldi|chahiye)\b/i;

const URDU_DIGIT_MAP: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

function normalizeDigits(text: string): string {
  return text.replace(/[۰-۹]/g, (d) => URDU_DIGIT_MAP[d] ?? d);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toDynamicPlaceRef(place: ResolvedPlace): DynamicPlaceRef {
  return {
    name: place.name,
    lat: place.lat,
    lng: place.lng,
    nearestStopId: place.nearestStopId,
    feederDistanceKm: place.feederDistanceKm,
  };
}

function resolvePlaceOrDynamicRef(
  id?: string,
  ref?: DynamicPlaceRef
): ResolvedPlace | null {
  if (id) {
    const byId = resolvePlace(id);
    if (byId) return byId;
  }
  if (ref && typeof ref.name === 'string' && ref.name.trim()) {
    const localByName = resolvePlace(ref.name);
    if (localByName) return localByName;
    if (typeof ref.lat === 'number' && typeof ref.lng === 'number') {
      return buildDynamicPlace({
        name: ref.name,
        lat: ref.lat,
        lng: ref.lng,
      });
    }
  }
  return null;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function clampToMaxWords(
  text: string,
  maxWords = MAX_TELEGRAPH_WORDS
): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  const words = normalized.split(' ');
  if (words.length <= maxWords) return normalized;
  const sliced = words.slice(0, maxWords).join(' ');
  return sliced.replace(/[,:;•–—-]+$/, '').trim();
}

export function buildCompactPlaceDictionary(): string {
  const corridors = CORRIDOR_LIST.map((c) => `${c.id}:${c.shortName}`).join(',');
  const stops = Object.values(STOPS)
    .map((s) => `${s.id}:${s.name}`)
    .join('|');
  const landmarks = LANDMARKS.map((l) => `${l.id}:${l.name}`).join('|');
  return `CORRIDORS[${corridors}] STOPS[${stops}] LANDMARKS[${landmarks}]`;
}

export function detectAssistantLanguage(text: string): AssistantLanguage {
  if (URDU_SCRIPT_RE.test(text)) return 'ur';
  if (ROMAN_URDU_CUE_RE.test(text)) return 'ur-roman';
  return 'en';
}

function extractCorridorId(text: string): CorridorId | undefined {
  const normalized = normalizeDigits(text).toLowerCase();
  if (/\bgreen\s*line\b|\bgl\b|گرین\s*لائن/.test(normalized)) {
    return 'GL';
  }
  const urduRoute = normalized.match(/آر\s*(1|2|3|4|9)/);
  if (urduRoute) {
    return `R${urduRoute[1]}` as CorridorId;
  }
  const routeMatch = normalized.match(/\b(r[12349])(?:-\d{2})?\b/i);
  if (routeMatch) {
    return routeMatch[1].toUpperCase() as CorridorId;
  }
  return undefined;
}

function extractMaxBudgetPkr(text: string): number | undefined {
  const normalized = normalizeDigits(text);
  const patterns = [
    /\b(?:under|below|max|budget|rs\.?|pkr)\s*(\d{2,4})\b/i,
    /\b(\d{2,4})\s*(?:rs|pkr|rupay|rupees|روپے)\b/i,
  ];
  for (const re of patterns) {
    const m = normalized.match(re);
    if (m) {
      const value = Number(m[1]);
      if (Number.isFinite(value) && value >= 10 && value <= 5000) {
        return value;
      }
    }
  }
  return undefined;
}

interface PlaceMatch {
  place: ResolvedPlace;
  index: number;
  length: number;
}

function findPlaceMatches(text: string): PlaceMatch[] {
  const lower = text.toLowerCase();
  const candidates: Array<{
    place: ResolvedPlace;
    term: string;
    isAscii: boolean;
  }> = [];

  for (const place of getAllPlaces()) {
    const terms = new Set<string>([place.name, place.urduName, ...place.aliases]);
    for (const raw of terms) {
      const term = raw.trim().toLowerCase();
      if (term.length < 2) continue;
      const isAscii = /^[a-z0-9\s\-().]+$/i.test(term);
      candidates.push({
        place,
        term,
        isAscii,
      });
    }
  }

  // Longest terms first so "naya nazimabad" beats "nazimabad"
  candidates.sort((a, b) => b.term.length - a.term.length);

  const claimedRanges: Array<[number, number]> = [];
  const matches: PlaceMatch[] = [];
  const seenIds = new Set<string>();

  for (const candidate of candidates) {
    if (seenIds.has(candidate.place.id)) continue;

    let matchIndex = -1;
    let matchLen = candidate.term.length;

    if (candidate.isAscii) {
      const escaped = escapeRegExp(candidate.term).replace(/\\?\s+/g, '[\\s\\-]+');
      const re = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i');
      const m = re.exec(lower);
      if (m) {
        matchIndex = m.index;
        matchLen = m[0].length;
      }
    } else {
      const idx = lower.indexOf(candidate.term);
      if (idx !== -1) {
        matchIndex = idx;
      }
    }

    if (matchIndex === -1) continue;
    const matchEnd = matchIndex + matchLen;
    const overlaps = claimedRanges.some(
      ([s, e]) => matchIndex < e && matchEnd > s
    );
    if (overlaps) continue;

    claimedRanges.push([matchIndex, matchEnd]);
    seenIds.add(candidate.place.id);
    matches.push({
      place: candidate.place,
      index: matchIndex,
      length: matchLen,
    });
  }

  return matches.sort((a, b) => a.index - b.index);
}

function splitOriginDestinationHint(text: string): {
  originHint?: string;
  destinationHint?: string;
} {
  const splitPatterns = [
    /(.+?)\s*(?:->|→)\s*(.+)/,
    /(?:^|\b)from\s+(.+?)\s+\bto\b\s+(.+)/i,
    /(.+?)\s+\b(?:se|say)\b\s+(.+?)(?:\s+\b(?:jana|jaana|tak|bus|kitni|kab|under|rs)\b.*)?$/i,
    /(.+?)\s+سے\s+(.+?)(?:\s+(?:جانا|تک|کیسے|بس).*)?$/,
  ];
  for (const re of splitPatterns) {
    const m = text.match(re);
    if (m) {
      return { originHint: m[1].trim(), destinationHint: m[2].trim() };
    }
  }
  return {};
}

export function extractActionDeterministically(
  text: string,
  selectedStopId = 'baloch-colony'
): ExtractedAssistantAction {
  const cleaned = text.trim();
  const routeId = extractCorridorId(cleaned);
  const maxBudgetPkr = extractMaxBudgetPkr(cleaned);
  const fallbackStopId = STOPS[selectedStopId] ? selectedStopId : 'baloch-colony';

  if (!cleaned) {
    return { mode: 'stop', stopId: fallbackStopId };
  }

  const splitHint = splitOriginDestinationHint(cleaned);
  if (splitHint.originHint && splitHint.destinationHint) {
    const originMatches = findPlaceMatches(splitHint.originHint);
    const destMatches = findPlaceMatches(splitHint.destinationHint);
    const o = originMatches[0]?.place;
    const d = destMatches[0]?.place;
    if (o && d && o.id !== d.id) {
      return {
        mode: 'plan',
        originId: o.id,
        destinationId: d.id,
        originNearestStopId: o.nearestStopId,
        destinationNearestStopId: d.nearestStopId,
        ...(o.id.startsWith('area-') ? { originPlace: toDynamicPlaceRef(o) } : {}),
        ...(d.id.startsWith('area-') ? { destinationPlace: toDynamicPlaceRef(d) } : {}),
        ...(routeId ? { routeId } : {}),
        ...(maxBudgetPkr !== undefined ? { maxBudgetPkr } : {}),
      };
    }
  }

  const matches = findPlaceMatches(cleaned);
  if (matches.length >= 2) {
    const o = matches[0].place;
    const d = matches[1].place;
    return {
      mode: 'plan',
      originId: o.id,
      destinationId: d.id,
      originNearestStopId: o.nearestStopId,
      destinationNearestStopId: d.nearestStopId,
      ...(o.id.startsWith('area-') ? { originPlace: toDynamicPlaceRef(o) } : {}),
      ...(d.id.startsWith('area-') ? { destinationPlace: toDynamicPlaceRef(d) } : {}),
      ...(routeId ? { routeId } : {}),
      ...(maxBudgetPkr !== undefined ? { maxBudgetPkr } : {}),
    };
  }

  if (matches.length === 1) {
    const loc = matches[0].place;
    return {
      mode: 'stop',
      stopId: loc.nearestStopId,
      ...(loc.kind === 'landmark' ? { locationPlace: toDynamicPlaceRef(loc) } : {}),
      ...(routeId ? { routeId } : {}),
      ...(maxBudgetPkr !== undefined ? { maxBudgetPkr } : {}),
    };
  }

  if (routeId) {
    return {
      mode: 'bus-status',
      routeId,
      stopId: fallbackStopId,
      ...(maxBudgetPkr !== undefined ? { maxBudgetPkr } : {}),
    };
  }

  return {
    mode: 'stop',
    stopId: fallbackStopId,
    ...(maxBudgetPkr !== undefined ? { maxBudgetPkr } : {}),
  };
}

function validCorridorId(raw: unknown): CorridorId | undefined {
  if (typeof raw !== 'string') return undefined;
  const upper = raw.toUpperCase();
  if (upper in CORRIDORS) return upper as CorridorId;
  return undefined;
}

export function sanitizeExtractedAction(
  raw: Partial<ExtractedAssistantAction> | undefined,
  fallbackText = '',
  selectedStopId = 'baloch-colony'
): ExtractedAssistantAction {
  const fallback = extractActionDeterministically(fallbackText, selectedStopId);
  if (!raw || typeof raw !== 'object') return fallback;

  const routeId = validCorridorId(raw.routeId) ?? fallback.routeId;
  const maxBudgetPkr =
    typeof raw.maxBudgetPkr === 'number' &&
    Number.isFinite(raw.maxBudgetPkr) &&
    raw.maxBudgetPkr > 0
      ? Math.round(raw.maxBudgetPkr)
      : fallback.maxBudgetPkr;

  const resolvedOrigin = resolvePlaceOrDynamicRef(raw.originId, raw.originPlace);
  const resolvedDest = resolvePlaceOrDynamicRef(
    raw.destinationId,
    raw.destinationPlace
  );
  const resolvedStop = resolvePlaceOrDynamicRef(raw.stopId, raw.locationPlace);

  if (
    raw.mode === 'plan' &&
    resolvedOrigin &&
    resolvedDest &&
    resolvedOrigin.id !== resolvedDest.id
  ) {
    return {
      mode: 'plan',
      originId: resolvedOrigin.id,
      destinationId: resolvedDest.id,
      originNearestStopId: resolvedOrigin.nearestStopId,
      destinationNearestStopId: resolvedDest.nearestStopId,
      ...(raw.originPlace || resolvedOrigin.id.startsWith('area-') || resolvedOrigin.id.startsWith('dyn-')
        ? { originPlace: toDynamicPlaceRef(resolvedOrigin) }
        : {}),
      ...(raw.destinationPlace || resolvedDest.id.startsWith('area-') || resolvedDest.id.startsWith('dyn-')
        ? { destinationPlace: toDynamicPlaceRef(resolvedDest) }
        : {}),
      ...(routeId ? { routeId } : {}),
      ...(maxBudgetPkr !== undefined ? { maxBudgetPkr } : {}),
    };
  }

  if (raw.mode === 'bus-status' && routeId) {
    return {
      mode: 'bus-status',
      routeId,
      stopId: resolvedStop?.nearestStopId ?? fallback.stopId ?? 'baloch-colony',
      ...(resolvedStop?.kind === 'landmark'
        ? { locationPlace: toDynamicPlaceRef(resolvedStop) }
        : {}),
      ...(maxBudgetPkr !== undefined ? { maxBudgetPkr } : {}),
    };
  }

  if (raw.mode === 'stop' && resolvedStop) {
    return {
      mode: 'stop',
      stopId: resolvedStop.nearestStopId,
      ...(resolvedStop.kind === 'landmark'
        ? { locationPlace: toDynamicPlaceRef(resolvedStop) }
        : {}),
      ...(routeId ? { routeId } : {}),
      ...(maxBudgetPkr !== undefined ? { maxBudgetPkr } : {}),
    };
  }

  if (fallback.mode !== 'unknown') {
    return {
      ...fallback,
      ...(routeId ? { routeId } : {}),
      ...(maxBudgetPkr !== undefined ? { maxBudgetPkr } : {}),
    };
  }

  return fallback;
}

export function computeDeterministicTelegraphReply(params: {
  action: ExtractedAssistantAction;
  language: AssistantLanguage;
  buses: TelemetryPacket[];
  rainBufferMin?: number;
  nowMs?: number;
}): { reply: string; resolvedAction: ExtractedAssistantAction } {
  const { action, language, buses } = params;
  const rainBufferMin = params.rainBufferMin ?? 0;
  const nowMs = params.nowMs ?? Date.now();

  if (action.mode === 'plan' && (action.originId || action.originPlace) && (action.destinationId || action.destinationPlace)) {
    const origin = resolvePlaceOrDynamicRef(action.originId, action.originPlace);
    const dest = resolvePlaceOrDynamicRef(
      action.destinationId,
      action.destinationPlace
    );
    const options =
      origin && dest
        ? planTrip(origin, dest, buses, {
            rainBufferMin,
            nowMs,
          })
        : [];
    const best = options[0];

    if (origin && dest && best) {
      const roadKm = Math.max(
        0.5,
        Number((haversineKm(placeCoords(origin), placeCoords(dest)) * 1.3).toFixed(1))
      );
      const rickshaw = calculateFairRickshaw({
        distanceKm: roadKm,
        source: 'haversine-fallback',
        nowMs,
        isRaining: rainBufferMin > 0,
      });
      const verdict = computeVerdict(best, rickshaw);
      const routeChain = best.legs.map((l) => l.routeId).join('+');
      const originStopName = STOPS[origin.nearestStopId]?.name;
      const destStopName = STOPS[dest.nearestStopId]?.name;
      const isDynamic =
        Boolean(action.originPlace) ||
        Boolean(action.destinationPlace) ||
        origin.id.startsWith('area-') ||
        dest.id.startsWith('area-') ||
        origin.id.startsWith('dyn-') ||
        dest.id.startsWith('dyn-');
      const stopHint =
        isDynamic && originStopName && destStopName
          ? `Via ${originStopName}→${destStopName}. `
          : '';
      const budgetNote =
        action.maxBudgetPkr !== undefined && best.totalCostPkr > action.maxBudgetPkr
          ? language === 'ur'
            ? `بجٹ Rs. ${action.maxBudgetPkr} سے زیادہ۔`
            : `Over Rs. ${action.maxBudgetPkr} budget.`
          : '';

      let rawReply = '';
      if (language === 'ur') {
        rawReply = `${routeChain}: ${best.totalDurationMin} منٹ، کرایہ Rs. ${best.totalCostPkr}۔ ${best.worstCrowdTier.displayLabel}۔ رکشہ Rs. ${rickshaw.lowPkr}-${rickshaw.highPkr}۔ ${verdict.type}۔ ${budgetNote}`;
      } else if (language === 'ur-roman') {
        rawReply = `${routeChain} ${stopHint}${best.totalDurationMin} min, Rs. ${best.totalCostPkr}. ${best.worstCrowdTier.displayLabel}. Rickshaw Rs. ${rickshaw.lowPkr}-${rickshaw.highPkr}. ${verdict.type}. ${budgetNote}`;
      } else {
        rawReply = `${routeChain} ${stopHint}${best.totalDurationMin} min, Rs. ${best.totalCostPkr} (${best.worstCrowdTier.displayLabel}). Rickshaw Rs. ${rickshaw.lowPkr}-${rickshaw.highPkr}. ${verdict.type}. ${budgetNote}`;
      }

      return {
        reply: clampToMaxWords(rawReply),
        resolvedAction: {
          ...action,
          originId: origin.id,
          destinationId: dest.id,
          originNearestStopId: origin.nearestStopId,
          destinationNearestStopId: dest.nearestStopId,
          ...(isDynamic
            ? {
                originPlace: toDynamicPlaceRef(origin),
                destinationPlace: toDynamicPlaceRef(dest),
              }
            : {}),
        },
      };
    }
  }

  if (action.mode === 'bus-status' && action.routeId) {
    const corridor = CORRIDORS[action.routeId];
    const liveBus = buses.find((b) => b.routeId === action.routeId);
    if (liveBus) {
      const crowd = classifyCrowdTier(liveBus.occupancy, liveBus.fleetType);
      const stopId = action.stopId && STOPS[action.stopId] ? action.stopId : undefined;
      const arrival = stopId
        ? getArrivalsForStop(stopId, [liveBus], { rainBufferMin, nowMs }).find(
            (a) => a.routeId === action.routeId
          )
        : undefined;
      const etaText = arrival ? arrival.ledText : `${liveBus.speedKmh} km/h`;
      const verdictWord =
        crowd.id === 'packed-overloaded'
          ? 'SWITCH'
          : arrival && arrival.etaMinutes > 20
            ? 'SWITCH'
            : arrival && arrival.etaMinutes > 15
              ? 'BORDERLINE'
              : 'WAIT';

      let rawReply = '';
      if (language === 'ur') {
        rawReply = `${liveBus.busId} (${corridor.shortName}): ${liveBus.occupancy}/${liveBus.maxCapacity} ${crowd.displayLabel}، ${etaText}۔ ${verdictWord}۔`;
      } else if (language === 'ur-roman') {
        rawReply = `${liveBus.busId}: ${etaText}, ${liveBus.occupancy}/${liveBus.maxCapacity} ${crowd.displayLabel}. Speed ${liveBus.speedKmh} km/h. ${verdictWord}.`;
      } else {
        rawReply = `${liveBus.busId} (${corridor.shortName}): ${etaText}, ${liveBus.occupancy}/${liveBus.maxCapacity} ${crowd.displayLabel}, ${liveBus.speedKmh} km/h. ${verdictWord}.`;
      }

      return {
        reply: clampToMaxWords(rawReply),
        resolvedAction: action,
      };
    }

    const fallbackMsg =
      language === 'ur'
        ? `${corridor.shortName} فی الحال شیڈول ہیڈ وے ${corridor.peakHeadwayMin} منٹ پر ہے۔`
        : language === 'ur-roman'
          ? `${corridor.shortName}: live bus nahi, Scheduled Est. ${corridor.peakHeadwayMin} min headway.`
          : `${corridor.shortName}: Scheduled Est. every ${corridor.peakHeadwayMin} min peak headway.`;
    return {
      reply: clampToMaxWords(fallbackMsg),
      resolvedAction: action,
    };
  }

  const resolvedLoc = action.locationPlace
    ? resolvePlaceOrDynamicRef(action.stopId, action.locationPlace)
    : null;
  const stopId =
    action.stopId && STOPS[action.stopId]
      ? action.stopId
      : resolvedLoc?.nearestStopId ?? 'baloch-colony';
  const stop = STOPS[stopId];
  const arrivals = getArrivalsForStop(stopId, buses, { rainBufferMin, nowMs });
  const filtered = action.routeId
    ? arrivals.filter((a) => a.routeId === action.routeId)
    : arrivals;
  const next = filtered[0] ?? arrivals[0];

  const feederDist =
    resolvedLoc?.feederDistanceKm ?? action.locationPlace?.feederDistanceKm ?? 0;
  const nearestNote =
    action.locationPlace && feederDist > 0
      ? language === 'ur'
        ? `قریب ترین اسٹاپ ${stop.urduName} (${feederDist.toFixed(1)} کلومیٹر)۔ `
        : `Nearest: ${stop.name} (${feederDist.toFixed(1)} km). `
      : '';

  if (!next) {
    const emptyReply =
      language === 'ur'
        ? `${nearestNote}${stop.urduName} پر فی الحال کوئی بس دستیاب نہیں۔`
        : `${nearestNote}${stop.name}: No live buses approaching right now.`;
    return {
      reply: clampToMaxWords(emptyReply),
      resolvedAction: { ...action, mode: 'stop', stopId },
    };
  }

  const verdictWord =
    next.crowdTier.id === 'packed-overloaded' || next.etaMinutes > 20
      ? 'SWITCH'
      : next.etaMinutes > 15
        ? 'BORDERLINE'
        : 'WAIT';

  let rawReply = '';
  if (language === 'ur') {
    rawReply = `${nearestNote}${stop.urduName}: ${next.busId} ${next.ledText}، ${next.occupancy}/${next.maxCapacity} ${next.crowdTier.displayLabel}۔ ${verdictWord}۔`;
  } else if (language === 'ur-roman') {
    rawReply = `${nearestNote}${stop.name}: ${next.busId} ${next.ledText} (${next.destinationLabel}), ${next.occupancy}/${next.maxCapacity} ${next.crowdTier.displayLabel}. ${verdictWord}.`;
  } else {
    rawReply = `${nearestNote}${stop.name}: ${next.busId} ${next.ledText} toward ${next.destinationLabel}, ${next.occupancy}/${next.maxCapacity} ${next.crowdTier.displayLabel}. ${verdictWord}.`;
  }

  return {
    reply: clampToMaxWords(rawReply),
    resolvedAction: { ...action, mode: 'stop', stopId },
  };
}
