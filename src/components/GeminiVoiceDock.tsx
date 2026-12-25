import { Mic, Send, Sparkles, Square, Volume2, VolumeX } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  MAX_AUDIO_DURATION_SEC,
  computeDeterministicTelegraphReply,
  detectAssistantLanguage,
  extractActionDeterministically,
  type AssistantLanguage,
  type ChatRequestPayload,
  type ChatResponsePayload,
} from '../domain/assistantEngine';
import { buildDynamicPlace } from '../domain/placeResolver';
import { useApp } from '../state/AppProvider';

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio recording'));
    reader.readAsDataURL(blob);
  });
}

function formatSec(sec: number): string {
  const clamped = Math.max(0, Math.min(MAX_AUDIO_DURATION_SEC, Math.floor(sec)));
  return `0:${String(clamped).padStart(2, '0')}`;
}

export function GeminiVoiceDock() {
  const {
    buses,
    weather,
    selectedStopId,
    nowMs,
    mediaDevicesProvider,
    chatFetcher,
    setCommuterTab,
    setSelectedStopId,
    setOriginId,
    setDestinationId,
    setDynamicOrigin,
    setDynamicDestination,
    setHighlightedCorridors,
    setHighlightedStops,
  } = useApp();

  const [queryText, setQueryText] = useState('');
  const [reply, setReply] = useState<string>(
    'Ask in English, Roman Urdu, or Urdu for live ETAs & Verdicts.'
  );
  const [replyLanguage, setReplyLanguage] = useState<AssistantLanguage>('en');
  const [replySource, setReplySource] = useState<'idle' | 'gemini' | 'fallback'>('idle');
  const [replyFallbackReason, setReplyFallbackReason] = useState<
    ChatResponsePayload['fallbackReason'] | undefined
  >(undefined);
  const [loading, setLoading] = useState(false);
  const [speakEnabled, setSpeakEnabled] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartedAtRef = useRef<number>(0);
  const capTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const submitPayloadRef = useRef<
    (partial: Pick<ChatRequestPayload, 'text' | 'audio'>) => Promise<void>
  >(async () => {});

  const clearRecordingTimers = useCallback(() => {
    if (capTimerRef.current) {
      clearTimeout(capTimerRef.current);
      capTimerRef.current = null;
    }
    if (tickTimerRef.current) {
      clearInterval(tickTimerRef.current);
      tickTimerRef.current = null;
    }
  }, []);

  const stopMediaTracks = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearRecordingTimers();
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // Ignore teardown errors
      }
      stopMediaTracks();
    };
  }, [clearRecordingTimers, stopMediaTracks]);

  const speakText = useCallback(
    (text: string, language: AssistantLanguage) => {
      if (!speakEnabled || typeof window === 'undefined') return;
      if (!('speechSynthesis' in window) || typeof window.speechSynthesis?.speak !== 'function') {
        return;
      }
      try {
        window.speechSynthesis.cancel?.();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = language === 'en' ? 'en-US' : 'ur-PK';
        window.speechSynthesis.speak(utterance);
      } catch {
        // Speech synthesis optional
      }
    },
    [speakEnabled]
  );

  const applyAssistantAction = useCallback(
    (res: ChatResponsePayload) => {
      setReply(res.reply);
      setReplyLanguage(res.language);
      setReplySource(res.source);
      setReplyFallbackReason(res.fallbackReason);

      const { action } = res;
      if (action.mode === 'plan' && (action.originId || action.originPlace) && (action.destinationId || action.destinationPlace)) {
        const dynOrigin = action.originPlace
          ? buildDynamicPlace({
              name: action.originPlace.name,
              lat: action.originPlace.lat,
              lng: action.originPlace.lng,
            })
          : null;
        const dynDest = action.destinationPlace
          ? buildDynamicPlace({
              name: action.destinationPlace.name,
              lat: action.destinationPlace.lat,
              lng: action.destinationPlace.lng,
            })
          : null;

        if (dynOrigin) {
          setDynamicOrigin(dynOrigin);
        } else if (action.originId) {
          setOriginId(action.originId);
        }

        if (dynDest) {
          setDynamicDestination(dynDest);
        } else if (action.destinationId) {
          setDestinationId(action.destinationId);
        }

        setHighlightedCorridors([]);
        setHighlightedStops([]);
        setCommuterTab('plan');
      } else if (action.mode === 'bus-status' && action.routeId) {
        setHighlightedCorridors([action.routeId]);
        setHighlightedStops(action.stopId ? [action.stopId] : []);
        if (action.stopId) {
          setSelectedStopId(action.stopId);
          setCommuterTab('stop');
        }
      } else if (action.mode === 'stop' && action.stopId) {
        setSelectedStopId(action.stopId);
        setCommuterTab('stop');
        setHighlightedStops([action.stopId]);
        setHighlightedCorridors(action.routeId ? [action.routeId] : []);
      }

      speakText(res.reply, res.language);
    },
    [
      setCommuterTab,
      setDestinationId,
      setDynamicDestination,
      setDynamicOrigin,
      setHighlightedCorridors,
      setHighlightedStops,
      setOriginId,
      setSelectedStopId,
      speakText,
    ]
  );

  const runClientFallback = useCallback(
    (partial: Pick<ChatRequestPayload, 'text' | 'audio'>): ChatResponsePayload => {
      const text = partial.text ?? '';
      if (partial.audio && !text.trim()) {
        return {
          reply:
            'Could not reach voice assistant. Tap mic to retry or type your question.',
          language: 'en',
          action: { mode: 'unknown' },
          source: 'fallback',
          fallbackReason: 'error',
        };
      }
      const language = detectAssistantLanguage(text);
      const action = extractActionDeterministically(text, selectedStopId);
      const { reply: fallbackReply, resolvedAction } =
        computeDeterministicTelegraphReply({
          action,
          language,
          buses,
          rainBufferMin: weather.rainBufferMin,
          nowMs,
        });
      return {
        reply: fallbackReply,
        language,
        action: resolvedAction,
        source: 'fallback',
        fallbackReason: 'error',
      };
    },
    [buses, nowMs, selectedStopId, weather.rainBufferMin]
  );

  const submitPayload = useCallback(
    async (partial: Pick<ChatRequestPayload, 'text' | 'audio'>) => {
      setLoading(true);
      setMicError(null);
      const payload: ChatRequestPayload = {
        ...partial,
        buses,
        weather: {
          rainBufferMin: weather.rainBufferMin,
          conditionLabel: weather.conditionLabel,
        },
        selectedStopId,
        nowMs,
      };

      try {
        let response: ChatResponsePayload;
        if (chatFetcher) {
          response = await chatFetcher(payload);
        } else {
          const controller = new AbortController();
          const fetchTimeoutMs = partial.audio ? 16_000 : 7_000;
          const timer = setTimeout(() => controller.abort(), fetchTimeoutMs);
          try {
            const res = await fetch('/api/chat', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
              signal: controller.signal,
            });
            if (!res.ok) {
              throw new Error(`HTTP ${res.status}`);
            }
            response = (await res.json()) as ChatResponsePayload;
          } finally {
            clearTimeout(timer);
          }
        }
        applyAssistantAction(response);
      } catch {
        applyAssistantAction(runClientFallback(partial));
      } finally {
        setLoading(false);
      }
    },
    [applyAssistantAction, buses, chatFetcher, nowMs, runClientFallback, selectedStopId, weather]
  );

  submitPayloadRef.current = submitPayload;

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = queryText.trim();
    if (!trimmed || loading) return;
    void submitPayload({ text: trimmed });
  };

  const stopRecording = useCallback(() => {
    clearRecordingTimers();
    setIsRecording(false);
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        stopMediaTracks();
      }
    } else {
      stopMediaTracks();
    }
  }, [clearRecordingTimers, stopMediaTracks]);

  const handleMicToggle = async () => {
    if (isRecording) {
      stopRecording();
      return;
    }

    setMicError(null);
    if (
      !mediaDevicesProvider ||
      typeof mediaDevicesProvider.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicError('Voice recording is unavailable in this browser. Type your question instead.');
      return;
    }

    try {
      const stream = await mediaDevicesProvider.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickSupportedAudioMime();
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          ...(mimeType ? { mimeType } : {}),
          audioBitsPerSecond: 32_000,
        });
      } catch {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
      }

      chunksRef.current = [];
      recordStartedAtRef.current = Date.now();
      setRecordingSec(0);
      setIsRecording(true);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        clearRecordingTimers();
        setIsRecording(false);
        stopMediaTracks();
        const elapsedSec = Math.min(
          MAX_AUDIO_DURATION_SEC,
          Math.max(0.1, (Date.now() - recordStartedAtRef.current) / 1000)
        );
        const resolvedMime = mimeType || recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: resolvedMime });
        chunksRef.current = [];
        if (blob.size === 0) {
          setMicError(
            'No audio captured. Hold/speak for at least 1 second and try again.'
          );
          return;
        }
        void blobToBase64(blob)
          .then((base64) => {
            if (!base64) {
              setMicError(
                'No audio captured. Hold/speak for at least 1 second and try again.'
              );
              return;
            }
            return submitPayloadRef.current({
              audio: {
                base64,
                mimeType: resolvedMime,
                durationSec: Number(elapsedSec.toFixed(1)),
              },
            });
          })
          .catch(() => {
            setMicError('Could not process audio recording.');
          });
      };

      recorder.start();

      tickTimerRef.current = setInterval(() => {
        const sec = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
        setRecordingSec(Math.min(MAX_AUDIO_DURATION_SEC, sec));
      }, 250);

      capTimerRef.current = setTimeout(() => {
        stopRecording();
      }, MAX_AUDIO_DURATION_SEC * 1000);
    } catch {
      stopMediaTracks();
      setIsRecording(false);
      setMicError('Microphone permission denied. Type your question instead.');
    }
  };

  return (
    <section
      aria-label="BusBuddy Voice and Text Assistant"
      data-testid="gemini-voice-dock"
      className="surface-card flex flex-col gap-2 rounded-xl p-2.5"
      style={{
        paddingBlockEnd: 'max(0.625rem, env(safe-area-inset-bottom))',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => {
            const sample = 'R2 kitni bhari hai?';
            setQueryText(sample);
            void submitPayload({ text: sample });
          }}
          className="touch-target surface-interactive inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold"
        >
          <Sparkles className="size-3 text-emerald-400" aria-hidden="true" />
          &quot;R2 kitni bhari hai?&quot;
        </button>

        <div className="flex items-center gap-1.5">
          {replySource !== 'idle' ? (
            <span
              className="font-mono-tabular rounded border px-1.5 py-0.5 text-[0.625rem] font-semibold"
              data-testid="gemini-source-badge"
              title={
                replySource === 'fallback' && replyFallbackReason
                  ? `Fallback reason: ${replyFallbackReason}`
                  : undefined
              }
              style={{
                borderColor:
                  replySource === 'gemini'
                    ? 'var(--crowd-seats-free)'
                    : 'var(--border-hairline)',
                color:
                  replySource === 'gemini'
                    ? 'var(--crowd-seats-free)'
                    : 'var(--text-secondary)',
              }}
            >
              {replySource === 'gemini' ? 'Gemini 3.5 Flash Lite' : 'Instant Fallback'}
            </span>
          ) : null}

          <button
            type="button"
            onClick={() => setSpeakEnabled((prev) => !prev)}
            aria-label="Read replies aloud"
            aria-pressed={speakEnabled}
            className="touch-target surface-interactive inline-flex items-center justify-center rounded-full p-1.5"
            title={speakEnabled ? 'Voice readout on' : 'Voice readout off'}
          >
            {speakEnabled ? (
              <Volume2 className="size-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <VolumeX className="size-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleMicToggle()}
          aria-label={isRecording ? 'Stop voice recording' : 'Ask BusBuddy by voice'}
          aria-pressed={isRecording}
          className="stage-override-btn inline-flex shrink-0 items-center justify-center rounded-full border text-white"
          style={{
            backgroundColor: isRecording
              ? 'var(--crowd-packed)'
              : 'var(--fleet-green-line-badge)',
            borderColor: isRecording ? 'var(--crowd-packed)' : 'var(--fleet-green-line)',
          }}
        >
          {isRecording ? (
            <Square className="size-4" aria-hidden="true" />
          ) : (
            <Mic className="size-4" aria-hidden="true" />
          )}
        </button>

        <input
          type="text"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          aria-label="Ask BusBuddy in English, Roman Urdu, or Urdu"
          placeholder="Ask EN / Roman Urdu / اردو..."
          className="surface-interactive touch-target min-w-0 flex-1 rounded-lg px-2.5 py-2 text-xs sm:text-sm"
          style={{ color: 'var(--text-primary)' }}
        />

        <button
          type="submit"
          disabled={loading || !queryText.trim()}
          aria-label="Send question"
          className="touch-target inline-flex shrink-0 items-center justify-center rounded-lg border px-2.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
          style={{
            backgroundColor: 'var(--fleet-green-line-badge)',
            borderColor: 'var(--fleet-green-line)',
          }}
        >
          <Send className="size-3.5" aria-hidden="true" />
        </button>
      </form>

      {isRecording ? (
        <p
          className="font-mono-tabular text-[0.6875rem] font-semibold"
          style={{ color: 'var(--crowd-packed)' }}
          aria-live="polite"
        >
          Recording {formatSec(recordingSec)} / 0:{MAX_AUDIO_DURATION_SEC} (auto-cap 12s)
        </p>
      ) : null}

      {micError ? (
        <p role="alert" className="text-[0.6875rem] font-medium" style={{ color: 'var(--crowd-packed)' }}>
          {micError}
        </p>
      ) : null}

      <p
        aria-live="polite"
        data-testid="gemini-reply"
        dir={replyLanguage === 'ur' ? 'rtl' : 'ltr'}
        lang={replyLanguage === 'ur' ? 'ur' : undefined}
        className="font-mono-tabular text-xs leading-snug"
        style={{
          color: loading ? 'var(--text-secondary)' : 'var(--text-primary)',
          textAlign: 'start',
        }}
      >
        {loading ? 'Checking live fleet…' : reply}
      </p>
    </section>
  );
}
