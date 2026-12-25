import { LANDMARKS, STOPS } from './catalog.js';
import { haversineKm } from './geo.js';
import type { LatLng, Stop } from './types';

export interface ResolvedPlace {
  id: string;
  name: string;
  urduName: string;
  kind: 'stop' | 'landmark';
  lat: number;
  lng: number;
  nearestStopId: string;
  feederDistanceKm: number;
  aliases: string[];
}

export const KARACHI_BOUNDS = {
  minLat: 24.7,
  maxLat: 25.2,
  minLng: 66.65,
  maxLng: 67.55,
};

export interface DynamicAreaEntry {
  id: string;
  name: string;
  urduName: string;
  lat: number;
  lng: number;
  aliases: string[];
}

/**
 * Offline directory of well-known Karachi neighborhoods and POIs not already in
 * STOPS or LANDMARKS. Nearest corridor stops and feeder distances are always
 * computed dynamically via `findNearestStop`.
 */
export const KARACHI_DYNAMIC_AREAS: DynamicAreaEntry[] = [
  { id: 'area-dha-phase-1', name: 'DHA Phase 1', urduName: 'ڈی ایچ اے فیز 1', lat: 24.8325, lng: 67.0548, aliases: ['dha phase 1', 'defence phase 1'] },
  { id: 'area-dha-phase-2', name: 'DHA Phase 2', urduName: 'ڈی ایچ اے فیز 2', lat: 24.8286, lng: 67.0691, aliases: ['dha phase 2', 'defence phase 2'] },
  { id: 'area-dha-phase-4', name: 'DHA Phase 4', urduName: 'ڈی ایچ اے فیز 4', lat: 24.8194, lng: 67.0615, aliases: ['dha phase 4', 'defence phase 4'] },
  { id: 'area-dha-phase-5', name: 'DHA Phase 5', urduName: 'ڈی ایچ اے فیز 5', lat: 24.8034, lng: 67.0432, aliases: ['dha phase 5', 'defence phase 5', 'zamzama'] },
  { id: 'area-dha-phase-6', name: 'DHA Phase 6', urduName: 'ڈی ایچ اے فیز 6', lat: 24.7985, lng: 67.0665, aliases: ['dha phase 6', 'defence phase 6', 'dha 6', 'bukhari commercial'] },
  { id: 'area-dha-phase-7', name: 'DHA Phase 7', urduName: 'ڈی ایچ اے فیز 7', lat: 24.8112, lng: 67.0816, aliases: ['dha phase 7', 'defence phase 7'] },
  { id: 'area-dha-phase-8', name: 'DHA Phase 8', urduName: 'ڈی ایچ اے فیز 8', lat: 24.7775, lng: 67.0752, aliases: ['dha phase 8', 'defence phase 8', 'emaar'] },
  { id: 'area-clifton', name: 'Clifton', urduName: 'کلفٹن', lat: 24.8138, lng: 67.0299, aliases: ['clifton block 2', 'clifton block 4', 'clifton block 5', 'clifton block 8'] },
  { id: 'area-sea-view', name: 'Sea View', urduName: 'سی ویو', lat: 24.7937, lng: 67.0315, aliases: ['sea view', 'seaview', 'clifton beach', 'سی ویو'] },
  { id: 'area-boat-basin', name: 'Boat Basin', urduName: 'بوٹ بیسن', lat: 24.8261, lng: 67.0252, aliases: ['boat basin', 'بوٹ بیسن'] },
  { id: 'area-tariq-road', name: 'Tariq Road', urduName: 'طارق روڈ', lat: 24.8716, lng: 67.0598, aliases: ['tariq road', 'tariq rd', 'طارق روڈ'] },
  { id: 'area-pechs', name: 'PECHS', urduName: 'پی ای سی ایچ ایس', lat: 24.8679, lng: 67.0574, aliases: ['pechs', 'pechs block 2', 'pechs block 6'] },
  { id: 'area-bahadurabad', name: 'Bahadurabad', urduName: 'بہادر آباد', lat: 24.8825, lng: 67.0695, aliases: ['bahadurabad', 'bahadurabad chowrangi', 'بہادر آباد'] },
  { id: 'area-gulshan-e-iqbal', name: 'Gulshan-e-Iqbal', urduName: 'گلشن اقبال', lat: 24.9204, lng: 67.0942, aliases: ['gulshan e iqbal', 'gulshan iqbal', 'gulshan', 'گلشن اقبال'] },
  { id: 'area-gulistan-e-johar', name: 'Gulistan-e-Johar', urduName: 'گلستان جوہر', lat: 24.9182, lng: 67.1315, aliases: ['gulistan e johar', 'gulistan johar', 'johar', 'گلستان جوہر'] },
  { id: 'area-johar-mor', name: 'Johar Mor', urduName: 'جوہر موڑ', lat: 24.9102, lng: 67.1225, aliases: ['johar mor', 'johar more', 'جوہر موڑ'] },
  { id: 'area-millennium-mall', name: 'Millennium Mall', urduName: 'ملینیم مال', lat: 24.9012, lng: 67.1155, aliases: ['millennium mall', 'millennium', 'ملینیم مال'] },
  { id: 'area-luckyone-mall', name: 'LuckyOne Mall', urduName: 'لکی ون مال', lat: 24.9324, lng: 67.0872, aliases: ['luckyone mall', 'lucky one', 'luckyone', 'لکی ون'] },
  { id: 'area-aga-khan-hospital', name: 'Aga Khan Hospital', urduName: 'آغا خان اسپتال', lat: 24.8919, lng: 67.0747, aliases: ['aga khan hospital', 'aga khan', 'akuh', 'آغا خان اسپتال'] },
  { id: 'area-liaquat-national', name: 'Liaquat National Hospital', urduName: 'لیاقت نیشنل اسپتال', lat: 24.8926, lng: 67.0685, aliases: ['liaquat national hospital', 'liaquat national', 'lnh', 'لیاقت نیشنل'] },
  { id: 'area-national-stadium', name: 'National Stadium', urduName: 'نیشنل اسٹیڈیم', lat: 24.8944, lng: 67.0819, aliases: ['national stadium', 'stadium road', 'نیشنل اسٹیڈیم'] },
  { id: 'area-ii-chundrigar', name: 'I.I. Chundrigar Road', urduName: 'آئی آئی چندریگر روڈ', lat: 24.8495, lng: 67.0082, aliases: ['i.i. chundrigar road', 'ii chundrigar', 'chundrigar road', 'chundrigar'] },
  { id: 'area-north-nazimabad', name: 'North Nazimabad', urduName: 'نارتھ ناظم آباد', lat: 24.9372, lng: 67.0419, aliases: ['north nazimabad', 'نارتھ ناظم آباد'] },
  { id: 'area-north-karachi', name: 'North Karachi', urduName: 'نارتھ کراچی', lat: 24.9852, lng: 67.0642, aliases: ['north karachi', 'نارتھ کراچی'] },
  { id: 'area-fb-area', name: 'Federal B Area', urduName: 'ایف بی ایریا', lat: 24.9295, lng: 67.0695, aliases: ['federal b area', 'fb area', 'ایف بی ایریا'] },
  { id: 'area-malir-cantt', name: 'Malir Cantt', urduName: 'ملیر کینٹ', lat: 24.9362, lng: 67.1965, aliases: ['malir cantt', 'ملیر کینٹ'] },
  { id: 'area-orangi-town', name: 'Orangi Town', urduName: 'اورنگی ٹاؤن', lat: 24.9502, lng: 66.9905, aliases: ['orangi town', 'orangi', 'اورنگی ٹاؤن'] },
  { id: 'area-lyari', name: 'Lyari', urduName: 'لیاری', lat: 24.8685, lng: 66.9952, aliases: ['lyari', 'لیاری'] },
  { id: 'area-garden', name: 'Garden', urduName: 'گارڈن', lat: 24.8768, lng: 67.0245, aliases: ['garden east', 'garden west', 'garden karachi', 'گارڈن'] },
  { id: 'area-soldier-bazaar', name: 'Soldier Bazaar', urduName: 'سولجر بازار', lat: 24.8788, lng: 67.0322, aliases: ['soldier bazaar', 'soldier bazar', 'سولجر بازار'] },
  { id: 'area-defence-mor', name: 'Defence Mor', urduName: 'ڈیفنس موڑ', lat: 24.8442, lng: 67.0585, aliases: ['defence mor', 'defence more', 'ڈیفنس موڑ'] },
  { id: 'area-shah-faisal-colony', name: 'Shah Faisal Colony', urduName: 'شاہ فیصل کالونی', lat: 24.8772, lng: 67.1475, aliases: ['shah faisal colony', 'shah faisal', 'شاہ فیصل کالونی'] },
  { id: 'area-model-colony', name: 'Model Colony', urduName: 'ماڈل کالونی', lat: 24.9062, lng: 67.1805, aliases: ['model colony', 'ماڈل کالونی'] },
  { id: 'area-scheme-33', name: 'Scheme 33', urduName: 'اسکیم 33', lat: 24.9605, lng: 67.1465, aliases: ['scheme 33', 'اسکیم 33'] },
  { id: 'area-safoora', name: 'Safoora Chowrangi', urduName: 'صفورا چورنگی', lat: 24.9482, lng: 67.1525, aliases: ['safoora', 'safoora chowrangi', 'safoora goth', 'صفورا'] },
  { id: 'area-korangi-industrial', name: 'Korangi Industrial Area', urduName: 'کورنگی انڈسٹریل ایریا', lat: 24.8355, lng: 67.1255, aliases: ['korangi industrial area', 'korangi industrial', 'kia karachi'] },
  { id: 'area-civil-hospital', name: 'Civil Hospital', urduName: 'سول اسپتال', lat: 24.8602, lng: 67.0112, aliases: ['civil hospital', 'chk karachi', 'سول اسپتال'] },
  { id: 'area-dow-ojha', name: 'Dow University / Ojha', urduName: 'ڈاؤ یونیورسٹی اوجھا', lat: 24.9445, lng: 67.1392, aliases: ['dow ojha', 'dow university', 'ojha campus', 'ڈاؤ یونیورسٹی'] },
  { id: 'area-sindh-secretariat', name: 'Sindh Secretariat', urduName: 'سندھ سیکرٹریٹ', lat: 24.8555, lng: 67.0185, aliases: ['sindh secretariat', 'secretariat', 'سندھ سیکرٹریٹ'] },
  { id: 'area-jinnah-airport', name: 'Jinnah International Airport', urduName: 'جناح انٹرنیشنل ایئرپورٹ', lat: 24.9065, lng: 67.1608, aliases: ['jinnah international airport', 'karachi airport', 'جناح ایئرپورٹ'] },
  { id: 'area-askari-4', name: 'Askari 4', urduName: 'عسکری 4', lat: 24.9018, lng: 67.1292, aliases: ['askari 4', 'askari iv', 'عسکری 4'] },
  { id: 'area-tipu-sultan', name: 'Tipu Sultan Road', urduName: 'ٹیپو سلطان روڈ', lat: 24.8682, lng: 67.0792, aliases: ['tipu sultan', 'tipu sultan road', 'ٹیپو سلطان'] },
];

export function isWithinKarachiBounds(coords: LatLng): boolean {
  return (
    Number.isFinite(coords.lat) &&
    Number.isFinite(coords.lng) &&
    coords.lat >= KARACHI_BOUNDS.minLat &&
    coords.lat <= KARACHI_BOUNDS.maxLat &&
    coords.lng >= KARACHI_BOUNDS.minLng &&
    coords.lng <= KARACHI_BOUNDS.maxLng
  );
}

export function findNearestStop(coords: LatLng): {
  stop: Stop;
  straightDistanceKm: number;
  feederDistanceKm: number;
} {
  const allStops = Object.values(STOPS);
  let bestStop = allStops[0];
  let bestDist = Infinity;

  for (const stop of allStops) {
    const dist = haversineKm(coords, stop);
    if (dist < bestDist) {
      bestDist = dist;
      bestStop = stop;
    }
  }

  const feederDistanceKm =
    bestDist <= 0.15 ? 0 : Number((bestDist * 1.3).toFixed(2));

  return {
    stop: bestStop,
    straightDistanceKm: Number(bestDist.toFixed(3)),
    feederDistanceKm,
  };
}

function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'place';
}

export function buildDynamicPlace(input: {
  name: string;
  lat: number;
  lng: number;
  id?: string;
  urduName?: string;
  aliases?: string[];
}): ResolvedPlace | null {
  if (!input.name.trim() || !isWithinKarachiBounds(input)) {
    return null;
  }
  const nearest = findNearestStop({ lat: input.lat, lng: input.lng });
  return {
    id: input.id ?? `dyn-${slugifyName(input.name)}`,
    name: input.name.trim(),
    urduName: input.urduName ?? input.name.trim(),
    kind: 'landmark',
    lat: Number(input.lat.toFixed(6)),
    lng: Number(input.lng.toFixed(6)),
    nearestStopId: nearest.stop.id,
    feederDistanceKm: nearest.feederDistanceKm,
    aliases: input.aliases ?? [input.name.trim().toLowerCase()],
  };
}

function toDynamicResolvedPlace(entry: DynamicAreaEntry): ResolvedPlace {
  const nearest = findNearestStop({ lat: entry.lat, lng: entry.lng });
  return {
    id: entry.id,
    name: entry.name,
    urduName: entry.urduName,
    kind: 'landmark',
    lat: entry.lat,
    lng: entry.lng,
    nearestStopId: nearest.stop.id,
    feederDistanceKm: nearest.feederDistanceKm,
    aliases: entry.aliases,
  };
}

function normalizeQuery(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ');
}

export function getAllPlaces(): ResolvedPlace[] {
  const landmarks: ResolvedPlace[] = LANDMARKS.map((lm) => ({
    id: lm.id,
    name: lm.name,
    urduName: lm.urduName,
    kind: 'landmark',
    lat: lm.lat,
    lng: lm.lng,
    nearestStopId: lm.nearestStopId,
    feederDistanceKm: lm.feederDistanceKm,
    aliases: lm.aliases,
  }));

  const stops: ResolvedPlace[] = Object.values(STOPS).map((stop) => ({
    id: stop.id,
    name: stop.name,
    urduName: stop.urduName,
    kind: 'stop',
    lat: stop.lat,
    lng: stop.lng,
    nearestStopId: stop.id,
    feederDistanceKm: 0,
    aliases: stop.aliases,
  }));

  const dynamicAreas = KARACHI_DYNAMIC_AREAS.map(toDynamicResolvedPlace);

  return [...landmarks, ...stops, ...dynamicAreas];
}

function getPrimaryPlaces(): ResolvedPlace[] {
  return [
    ...LANDMARKS.map((lm) => ({
      id: lm.id,
      name: lm.name,
      urduName: lm.urduName,
      kind: 'landmark' as const,
      lat: lm.lat,
      lng: lm.lng,
      nearestStopId: lm.nearestStopId,
      feederDistanceKm: lm.feederDistanceKm,
      aliases: lm.aliases,
    })),
    ...Object.values(STOPS).map((stop) => ({
      id: stop.id,
      name: stop.name,
      urduName: stop.urduName,
      kind: 'stop' as const,
      lat: stop.lat,
      lng: stop.lng,
      nearestStopId: stop.id,
      feederDistanceKm: 0,
      aliases: stop.aliases,
    })),
  ];
}

function findExactMatchInList(
  list: ResolvedPlace[],
  rawQuery: string,
  q: string
): ResolvedPlace | null {
  const byId = list.find((p) => p.id === rawQuery);
  if (byId) return byId;

  const exact = list.find(
    (p) =>
      normalizeQuery(p.name) === q ||
      normalizeQuery(p.urduName) === q ||
      p.aliases.some((alias) => normalizeQuery(alias) === q)
  );
  return exact ?? null;
}

function findMatchInList(
  list: ResolvedPlace[],
  rawQuery: string,
  q: string
): ResolvedPlace | null {
  const exact = findExactMatchInList(list, rawQuery, q);
  if (exact) return exact;

  const partial = list.find(
    (p) =>
      normalizeQuery(p.name).includes(q) ||
      p.urduName.includes(rawQuery.trim()) ||
      p.aliases.some((alias) => {
        const normAlias = normalizeQuery(alias);
        return (
          normAlias.includes(q) ||
          (normAlias.length >= 4 && q.includes(normAlias))
        );
      })
  );
  return partial ?? null;
}

export function resolveExactPlace(queryOrId: string): ResolvedPlace | null {
  const trimmed = queryOrId.trim();
  if (!trimmed) return null;
  const q = normalizeQuery(trimmed);

  const primaryMatch = findExactMatchInList(getPrimaryPlaces(), trimmed, q);
  if (primaryMatch) return primaryMatch;

  const dynamicAreas = KARACHI_DYNAMIC_AREAS.map(toDynamicResolvedPlace);
  return findExactMatchInList(dynamicAreas, trimmed, q);
}

export function resolvePlace(queryOrId: string): ResolvedPlace | null {
  if (!queryOrId.trim()) return null;
  const q = normalizeQuery(queryOrId);

  const primaryMatch = findMatchInList(getPrimaryPlaces(), queryOrId, q);
  if (primaryMatch) return primaryMatch;

  const dynamicAreas = KARACHI_DYNAMIC_AREAS.map(toDynamicResolvedPlace);
  return findMatchInList(dynamicAreas, queryOrId, q);
}

export function searchPlaces(query: string): ResolvedPlace[] {
  const all = getAllPlaces();
  const trimmed = query.trim();
  const q = normalizeQuery(trimmed);
  if (!q) return all;

  const exactMatches: ResolvedPlace[] = [];
  const startsWithMatches: ResolvedPlace[] = [];
  const containsMatches: ResolvedPlace[] = [];

  for (const p of all) {
    const normName = normalizeQuery(p.name);
    const normUrdu = normalizeQuery(p.urduName);
    const normAliases = p.aliases.map(normalizeQuery);

    if (
      p.id === trimmed ||
      normName === q ||
      normUrdu === q ||
      normAliases.some((a) => a === q)
    ) {
      exactMatches.push(p);
    } else if (
      normName.startsWith(q) ||
      p.urduName.startsWith(trimmed) ||
      normAliases.some((a) => a.startsWith(q))
    ) {
      startsWithMatches.push(p);
    } else if (
      normName.includes(q) ||
      p.urduName.includes(trimmed) ||
      normAliases.some((a) => a.includes(q))
    ) {
      containsMatches.push(p);
    }
  }

  return [...exactMatches, ...startsWithMatches, ...containsMatches];
}

export function placeCoords(place: ResolvedPlace): LatLng {
  return { lat: place.lat, lng: place.lng };
}
