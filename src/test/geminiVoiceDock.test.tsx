import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';
import { MAX_AUDIO_DURATION_SEC, countWords } from '../domain/assistantEngine';
import type { ChatRequestPayload, ChatResponsePayload } from '../domain/assistantEngine';
import { AppProvider } from '../state/AppProvider';
import { createLocalTelemetryStore } from '../store/telemetryStore';

describe('Gemini Voice & Text Dock (#09)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders 44x44px mic button, text input, sample chip, and speech toggle inside / and /demo', () => {
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const { unmount } = render(
      <AppProvider store={store} initialPath="/" disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    const dock = screen.getByTestId('gemini-voice-dock');
    expect(dock).toBeInTheDocument();
    const micBtn = screen.getByRole('button', { name: 'Ask BusBuddy by voice' });
    expect(micBtn).toHaveClass('stage-override-btn');
    expect(
      screen.getByRole('textbox', { name: /Ask BusBuddy in English/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /R2 kitni bhari hai/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Read replies aloud' })
    ).toBeInTheDocument();

    unmount();

    render(
      <AppProvider store={store} initialPath="/demo" disableReplayInterval>
        <AppShell />
      </AppProvider>
    );
    expect(screen.getByTestId('gemini-voice-dock')).toBeInTheDocument();
    store.dispose();
  });

  it('submits Roman Urdu trip query, syncs Plan Trip, and renders <=35-word reply in aria-live="polite"', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const chatFetcher = vi.fn(
      async (_payload: ChatRequestPayload): Promise<ChatResponsePayload> => ({
        reply: 'GL+R2: 45 min, Rs. 155. Standing Room. WAIT.',
        language: 'ur-roman',
        action: {
          mode: 'plan',
          originId: 'naya-nazimabad',
          destinationId: 'zaitoon-ashraf-it-park',
        },
        source: 'gemini',
      })
    );

    render(
      <AppProvider
        store={store}
        initialPath="/"
        chatFetcher={chatFetcher}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    const input = screen.getByRole('textbox', { name: /Ask BusBuddy in English/i });
    await user.type(input, 'Naya Nazimabad se Zaitoon Ashraf IT Park jana hai');
    await user.click(screen.getByRole('button', { name: 'Send question' }));

    await waitFor(() => {
      expect(chatFetcher).toHaveBeenCalledTimes(1);
      const replyEl = screen.getByTestId('gemini-reply');
      expect(replyEl).toHaveAttribute('aria-live', 'polite');
      expect(replyEl).toHaveTextContent('GL+R2: 45 min, Rs. 155');
      expect(countWords(replyEl.textContent ?? '')).toBeLessThanOrEqual(35);
      expect(screen.getByTestId('gemini-source-badge')).toHaveTextContent(
        'Gemini 3.5 Flash Lite'
      );
      expect(screen.getByRole('tab', { name: 'Plan Trip' })).toHaveAttribute(
        'aria-selected',
        'true'
      );
      expect(screen.getByTestId('plan-trip-panel')).toBeInTheDocument();
    });

    store.dispose();
  });

  it('clicks the sample R2 chip and speaks reply when speechSynthesis toggle is enabled', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const speak = vi.fn();
    const cancel = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      value: { speak, cancel },
      configurable: true,
    });
    class FakeUtterance {
      text: string;
      lang = '';
      constructor(text: string) {
        this.text = text;
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);

    const chatFetcher = vi.fn(
      async (_payload: ChatRequestPayload): Promise<ChatResponsePayload> => ({
        reply: 'R2-04: 05 MIN, 52/80 Standing Room. WAIT.',
        language: 'ur-roman',
        action: { mode: 'bus-status', routeId: 'R2', stopId: 'baloch-colony' },
        source: 'fallback',
        fallbackReason: 'missing-key',
      })
    );

    render(
      <AppProvider
        store={store}
        initialPath="/"
        chatFetcher={chatFetcher}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Read replies aloud' }));
    await user.click(screen.getByRole('button', { name: /R2 kitni bhari hai/i }));

    await waitFor(() => {
      expect(chatFetcher).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('gemini-reply')).toHaveTextContent('R2-04: 05 MIN');
      expect(screen.getByTestId('gemini-source-badge')).toHaveTextContent(
        'Instant Fallback'
      );
      expect(speak).toHaveBeenCalledTimes(1);
    });

    store.dispose();
  });

  it('records audio via MediaRecorder, auto-caps at 12s, and sends base64 payload', async () => {
    vi.useFakeTimers();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const trackStop = vi.fn();
    const getUserMedia = vi.fn(async () => ({
      getTracks: () => [{ stop: trackStop }],
    })) as unknown as (constraints: MediaStreamConstraints) => Promise<MediaStream>;

    let activeRecorder: FakeMediaRecorder | undefined;
    class FakeMediaRecorder {
      static isTypeSupported = (mime: string) => mime === 'audio/webm';
      state: 'inactive' | 'recording' = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      constructor(_stream: MediaStream, _opts?: { mimeType?: string }) {
        activeRecorder = this;
      }
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['abc'], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    }
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);

    const chatFetcher = vi.fn(
      async (_payload: ChatRequestPayload): Promise<ChatResponsePayload> => ({
        reply: 'Baloch Colony: R2-04 04 MIN, Standing Room. WAIT.',
        language: 'ur-roman',
        action: { mode: 'stop', stopId: 'baloch-colony', routeId: 'R2' },
        source: 'gemini',
      })
    );

    render(
      <AppProvider
        store={store}
        initialPath="/"
        mediaDevicesProvider={{ getUserMedia }}
        chatFetcher={chatFetcher}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    const micBtn = screen.getByRole('button', { name: 'Ask BusBuddy by voice' });
    await act(async () => {
      micBtn.click();
      await Promise.resolve();
    });

    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(activeRecorder?.state).toBe('recording');

    await act(async () => {
      vi.advanceTimersByTime(MAX_AUDIO_DURATION_SEC * 1000 + 100);
      await Promise.resolve();
    });

    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(activeRecorder?.state).toBe('inactive');

    vi.useRealTimers();
    await waitFor(() => {
      expect(chatFetcher).toHaveBeenCalledTimes(1);
      const sent = (chatFetcher.mock.calls as unknown[][])[0][0] as ChatRequestPayload;
      expect(sent.audio?.mimeType).toBe('audio/webm');
      expect(sent.audio?.base64.length).toBeGreaterThan(0);
      expect(sent.audio?.durationSec).toBeLessThanOrEqual(MAX_AUDIO_DURATION_SEC);
      expect(screen.getByTestId('gemini-reply')).toHaveTextContent('Baloch Colony: R2-04');
    });

    store.dispose();
  });

  it('guards empty audio recordings with an inline mic error and does not call chatFetcher', async () => {
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const trackStop = vi.fn();
    const getUserMedia = vi.fn(async () => ({
      getTracks: () => [{ stop: trackStop }],
    })) as unknown as (constraints: MediaStreamConstraints) => Promise<MediaStream>;

    class EmptyMediaRecorder {
      static isTypeSupported = (mime: string) => mime === 'audio/webm';
      state: 'inactive' | 'recording' = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob([], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    }
    vi.stubGlobal('MediaRecorder', EmptyMediaRecorder);
    const chatFetcher = vi.fn();

    render(
      <AppProvider
        store={store}
        initialPath="/"
        mediaDevicesProvider={{ getUserMedia }}
        chatFetcher={chatFetcher}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await act(async () => {
      screen.getByRole('button', { name: 'Ask BusBuddy by voice' }).click();
      await Promise.resolve();
    });
    await act(async () => {
      screen.getByRole('button', { name: 'Stop voice recording' }).click();
      await Promise.resolve();
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(/No audio captured/i);
    expect(chatFetcher).not.toHaveBeenCalled();
    store.dispose();
  });

  it('shows a clear voice retry reply instead of a fake Baloch Colony arrival when audio-only request fails', async () => {
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const getUserMedia = vi.fn(async () => ({
      getTracks: () => [{ stop: vi.fn() }],
    })) as unknown as (constraints: MediaStreamConstraints) => Promise<MediaStream>;

    class ShortMediaRecorder {
      static isTypeSupported = (mime: string) => mime === 'audio/webm';
      state: 'inactive' | 'recording' = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['voice-bytes'], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    }
    vi.stubGlobal('MediaRecorder', ShortMediaRecorder);
    const chatFetcher = vi.fn(async () => {
      throw new Error('network error');
    });

    render(
      <AppProvider
        store={store}
        initialPath="/"
        mediaDevicesProvider={{ getUserMedia }}
        chatFetcher={chatFetcher}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await act(async () => {
      screen.getByRole('button', { name: 'Ask BusBuddy by voice' }).click();
      await Promise.resolve();
    });
    await act(async () => {
      screen.getByRole('button', { name: 'Stop voice recording' }).click();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(chatFetcher).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('gemini-reply')).toHaveTextContent(
        /Could not reach voice assistant/i
      );
      expect(screen.getByTestId('gemini-reply')).not.toHaveTextContent(/Baloch Colony/i);
      expect(screen.getByTestId('gemini-source-badge')).toHaveTextContent(
        'Instant Fallback'
      );
    });
    store.dispose();
  });
});
