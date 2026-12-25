export interface FirebaseWebConfig {
  apiKey: string;
  authDomain?: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

const ROOM_ID_PATTERN = /^[A-Z0-9-]{3,32}$/;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function nonEmpty(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function readFirebaseConfig(
  env?: Record<string, string | undefined>
): FirebaseWebConfig | null {
  const source =
    env ??
    (typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env as Record<string, string | undefined>)
      : {});

  const apiKey = nonEmpty(source.VITE_FIREBASE_API_KEY);
  const projectId = nonEmpty(source.VITE_FIREBASE_PROJECT_ID);
  const appId = nonEmpty(source.VITE_FIREBASE_APP_ID);

  if (!apiKey || !projectId || !appId) {
    return null;
  }

  return {
    apiKey,
    authDomain: nonEmpty(source.VITE_FIREBASE_AUTH_DOMAIN),
    projectId,
    storageBucket: nonEmpty(source.VITE_FIREBASE_STORAGE_BUCKET),
    messagingSenderId: nonEmpty(source.VITE_FIREBASE_MESSAGING_SENDER_ID),
    appId,
  };
}

export function isFirebaseConfigured(
  env?: Record<string, string | undefined>
): boolean {
  return readFirebaseConfig(env) !== null;
}

export function sanitizeRoomId(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toUpperCase();
  if (!ROOM_ID_PATTERN.test(normalized)) return null;
  return normalized;
}

export function parseRoomIdFromSearch(search?: string): string | null {
  const rawSearch =
    search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (!rawSearch) return null;
  const params = new URLSearchParams(rawSearch);
  return sanitizeRoomId(params.get('room'));
}

export function generatePairingRoomCode(): string {
  const chars: string[] = [];
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < 4; i += 1) {
      chars.push(ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length]);
    }
  } else {
    for (let i = 0; i < 4; i += 1) {
      chars.push(
        ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)]
      );
    }
  }
  return `KHI-${chars.join('')}`;
}
