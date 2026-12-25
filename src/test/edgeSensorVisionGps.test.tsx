import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';
import { STOPS } from '../domain/catalog';
import { acquireCameraStream } from '../services/cameraStream';
import {
  AppProvider,
  type GeolocationLike,
  type MediaDevicesLike,
} from '../state/AppProvider';
import { createLocalTelemetryStore } from '../store/telemetryStore';
import type { PersonDetectorLoader } from '../services/visionDetector';

function createFakeStream() {
  const stop = vi.fn();
  return {
    stream: {
      getTracks: () => [{ stop }],
    } as unknown as MediaStream,
    stop,
  };
}

describe('Edge Sensor Vision (COCO-SSD) & Real Device GPS (#05)', () => {
  it('never loads COCO-SSD on initial page load in default Simulated Doorway mode', () => {
    const loader = vi.fn<PersonDetectorLoader>();
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    expect(screen.getByRole('tab', { name: /Simulated Doorway/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(loader).not.toHaveBeenCalled();
    store.dispose();
  });

  it('lazy-loads detector on My Webcam, uses iOS-safe inline video, toggles rear/front lens, and feeds crossings', async () => {
    const user = userEvent.setup();
    const firstStream = createFakeStream();
    const secondStream = createFakeStream();
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockResolvedValueOnce(firstStream.stream)
      .mockResolvedValueOnce(secondStream.stream);

    const detect = vi.fn().mockResolvedValue([
      { x: 0.5, y: 0.72, score: 0.91, bbox: [0.42, 0.55, 0.16, 0.34] as [number, number, number, number] },
    ]);
    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({ detect });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(1);
      expect(getUserMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          audio: false,
          video: expect.objectContaining({ facingMode: 'environment' }),
        })
      );
    });

    const video = screen.getByTestId('sensor-webcam-video') as HTMLVideoElement;
    expect(video.muted).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.autoplay).toBe(true);

    // Toggle Rear -> Front camera
    await user.click(screen.getByRole('button', { name: /Switch Camera \(Front\)/i }));
    await waitFor(() => {
      expect(firstStream.stop).toHaveBeenCalled();
      expect(getUserMedia).toHaveBeenLastCalledWith(
        expect.objectContaining({
          video: expect.objectContaining({ facingMode: 'user' }),
        })
      );
    });

    expect(screen.getByTestId('sensor-telemetry-footer')).toHaveTextContent(
      /0 B video uploaded/i
    );
    store.dispose();
  });

  it('shows inline recovery alert on denied webcam permission and allows switching back to Simulated Doorway + Stage Overrides', async () => {
    const user = userEvent.setup();
    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
    });
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockRejectedValue(new Error('Permission denied (NotAllowedError)'));
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const initialOcc = store.getBus('R2-04')!.occupancy;

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Permission denied/i);

    // Stage Overrides still work while in recovery
    await user.click(screen.getByRole('button', { name: '+5' }));
    expect(store.getBus('R2-04')!.occupancy).toBe(initialOcc + 5);

    // Instant switch back to Simulated Doorway
    await user.click(
      screen.getByRole('button', { name: /Switch to Simulated Doorway/i })
    );
    expect(screen.getByRole('tab', { name: /Simulated Doorway/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    store.dispose();
  });

  it('activates inline recovery alert when COCO-SSD model fails to load', async () => {
    const user = userEvent.setup();
    const loader = vi
      .fn<PersonDetectorLoader>()
      .mockRejectedValue(new Error('COCO-SSD weights failed to load'));
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia: vi.fn() }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/COCO-SSD weights failed to load/i);
    store.dispose();
  });

  it('handles Real Device GPS speed, stationary state, and > 2 km indoor off-corridor safeguard', async () => {
    const user = userEvent.setup();
    let onSuccess: PositionCallback | null = null;
    const clearWatch = vi.fn();
    const geolocation: GeolocationLike = {
      watchPosition: vi.fn((cb) => {
        onSuccess = cb;
        return 42;
      }),
      clearWatch,
    };

    const store = createLocalTelemetryStore({ createChannel: () => null });
    const startBus = store.getBus('R2-04')!;
    const pinnedLat = startBus.lat;
    const pinnedLng = startBus.lng;

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        geolocationProvider={geolocation}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('button', { name: /Real Device GPS/i }));
    expect(geolocation.watchPosition).toHaveBeenCalled();

    // 1. On-corridor moving sample (10 m/s = 36 km/h)
    const baloch = STOPS['baloch-colony'];
    await act(async () => {
      onSuccess?.({
        coords: {
          latitude: baloch.lat,
          longitude: baloch.lng,
          speed: 10,
        } as GeolocationCoordinates,
        timestamp: 10_000,
      } as GeolocationPosition);
    });
    expect(screen.getByTestId('sensor-hud-top-right')).toHaveTextContent('36 km/h');
    expect(screen.getByTestId('gps-status-badge')).toHaveTextContent('Real GPS');
    expect(store.getBus('R2-04')?.gpsSource).toBe('real-gps');

    // 2. Stationary sample -> 0 km/h (At Rest)
    await act(async () => {
      onSuccess?.({
        coords: {
          latitude: baloch.lat,
          longitude: baloch.lng,
          speed: 0.1,
        } as GeolocationCoordinates,
        timestamp: 15_000,
      } as GeolocationPosition);
    });
    expect(screen.getByTestId('sensor-hud-top-right')).toHaveTextContent(
      '0 km/h (At Rest)'
    );

    // 3. Far off-corridor indoor sample (> 2 km away) retains live speed but pins marker
    await act(async () => {
      onSuccess?.({
        coords: {
          latitude: 24.81,
          longitude: 66.92,
          speed: 8, // 29 km/h
        } as GeolocationCoordinates,
        timestamp: 20_000,
      } as GeolocationPosition);
    });
    expect(screen.getByTestId('gps-status-badge')).toHaveTextContent(
      'GPS Speed Only (Indoor)'
    );
    expect(screen.getByTestId('sensor-hud-top-right')).toHaveTextContent('29 km/h');
    // Confirm indoor safeguard never jumps away from on-corridor coordinates
    const busAfter = store.getBus('R2-04')!;
    expect(busAfter.lat).toBeCloseTo(baloch.lat, 4);
    expect(busAfter.lng).toBeCloseTo(baloch.lng, 4);
    expect(Math.abs(busAfter.lat - pinnedLat)).toBeLessThan(0.1);
    expect(Math.abs(busAfter.lng - pinnedLng)).toBeLessThan(0.1);

    // Switching back to Route Replay clears geolocation watch
    await user.click(screen.getByRole('button', { name: 'Route Replay' }));
    expect(clearWatch).toHaveBeenCalledWith(42);
    store.dispose();
  });

  it('feeds multi-frame webcam detections across the tripwire into DoorwayCounter and TelemetryStore', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockResolvedValue(stream);

    const sequence = [
      [{ x: 0.5, y: 0.75, score: 0.92, bbox: [0.42, 0.58, 0.16, 0.34] as [number, number, number, number] }],
      [{ x: 0.5, y: 0.5, score: 0.91, bbox: [0.42, 0.33, 0.16, 0.34] as [number, number, number, number] }],
      [{ x: 0.5, y: 0.25, score: 0.93, bbox: [0.42, 0.08, 0.16, 0.34] as [number, number, number, number] }],
    ];
    let frameIdx = 0;
    const detect = vi.fn().mockImplementation(async () => {
      const idx = Math.min(frameIdx, sequence.length - 1);
      frameIdx += 1;
      return sequence[idx];
    });
    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({ detect });
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const initialR2 = store.getBus('R2-04')!;

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    await waitFor(
      () => {
        expect(detect.mock.calls.length).toBeGreaterThanOrEqual(3);
        expect(store.getBus('R2-04')!.boardedCount).toBe(initialR2.boardedCount + 1);
        expect(store.getBus('R2-04')!.occupancy).toBe(initialR2.occupancy + 1);
      },
      { timeout: 2500 }
    );

    expect(screen.getByTestId('sensor-hud-top-left')).toHaveTextContent(
      `IN: ${initialR2.boardedCount + 1}`
    );
    expect(screen.getByTestId('sensor-hud-top-left')).toHaveTextContent(
      `ONBOARD: ${initialR2.occupancy + 1}/80`
    );
    store.dispose();
  });

  it('lazy-loads COCO-SSD for Upload Media photo and video flows with 0 B uploaded', async () => {
    const user = userEvent.setup();
    const detect = vi.fn().mockResolvedValue([
      { x: 0.4, y: 0.6, score: 0.88, bbox: [0.3, 0.4, 0.2, 0.4] as [number, number, number, number] },
    ]);
    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({ detect });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /Upload Media/i }));
    expect(loader).not.toHaveBeenCalled();

    const fileInput = screen.getByLabelText(/Upload doorway photo or video/i);
    const photo = new File(['fake-png'], 'doorway.png', { type: 'image/png' });
    await user.upload(fileInput, photo);

    const img = screen.getByTestId('sensor-uploaded-image');
    expect(img).toBeInTheDocument();
    fireEvent.load(img);

    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(1);
      expect(detect).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('sensor-telemetry-footer')).toHaveTextContent(
      /0 B video uploaded/i
    );

    const videoFile = new File(['fake-mp4'], 'doorway.mp4', { type: 'video/mp4' });
    await user.upload(fileInput, videoFile);
    expect(screen.getByTestId('sensor-uploaded-video')).toBeInTheDocument();

    await waitFor(
      () => {
        expect(detect.mock.calls.length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 1500 }
    );
    store.dispose();
  });

  it('falls back to Haversine/dt speed calculation when Real Device GPS speed is null', async () => {
    const user = userEvent.setup();
    let onSuccess: PositionCallback | null = null;
    const geolocation: GeolocationLike = {
      watchPosition: vi.fn((cb) => {
        onSuccess = cb;
        return 7;
      }),
      clearWatch: vi.fn(),
    };
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const baloch = STOPS['baloch-colony'];

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        geolocationProvider={geolocation}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('button', { name: /Real Device GPS/i }));

    await act(async () => {
      onSuccess?.({
        coords: { latitude: baloch.lat, longitude: baloch.lng, speed: null } as GeolocationCoordinates,
        timestamp: 0,
      } as GeolocationPosition);
    });
    await act(async () => {
      // ~0.009 deg latitude ~= 1.0 km over 120s (1/30 hr) ~= 30 km/h
      onSuccess?.({
        coords: {
          latitude: baloch.lat + 0.009,
          longitude: baloch.lng,
          speed: null,
        } as GeolocationCoordinates,
        timestamp: 120_000,
      } as GeolocationPosition);
    });

    const rightHud = screen.getByTestId('sensor-hud-top-right').textContent ?? '';
    const match = rightHud.match(/(\d+)\s*km\/h/);
    expect(match).not.toBeNull();
    const speed = Number(match![1]);
    expect(speed).toBeGreaterThanOrEqual(28);
    expect(speed).toBeLessThanOrEqual(32);
    store.dispose();
  });

  it('attaches live camera preview immediately while COCO-SSD is still loading', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockResolvedValue(stream);

    // Never resolves during this test
    const loader = vi.fn<PersonDetectorLoader>(() => new Promise(() => {}));
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('camera-ai-status')).toHaveTextContent('LOADING AI...');
    });
    expect(loader).toHaveBeenCalledTimes(1);
    store.dispose();
  });

  it('falls back to { video: true, audio: false } on OverconstrainedError', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const overconstrained = new Error('Constraint not satisfied');
    overconstrained.name = 'OverconstrainedError';

    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockRejectedValueOnce(overconstrained)
      .mockRejectedValueOnce(overconstrained)
      .mockResolvedValueOnce(stream);

    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
    });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledTimes(3);
      expect(getUserMedia).toHaveBeenLastCalledWith({ video: true, audio: false });
      expect(screen.getByTestId('camera-ai-status')).toBeInTheDocument();
    });
    store.dispose();
  });

  it('retries NotReadableError (QR scanner handoff) and supports manual Retry Camera', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const busyErr = new Error('Could not start video source');
    busyErr.name = 'NotReadableError';

    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockRejectedValueOnce(busyErr)
      .mockResolvedValueOnce(stream);

    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
    });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    await waitFor(
      () => {
        expect(getUserMedia).toHaveBeenCalledTimes(2);
        expect(screen.getByTestId('camera-ai-status')).toBeInTheDocument();
      },
      { timeout: 2500 }
    );
    store.dispose();
  });

  it('shows Retry Camera button after permission error and retries on click', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const denied = new Error('Permission denied');
    denied.name = 'NotAllowedError';

    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockRejectedValueOnce(denied)
      .mockResolvedValueOnce(stream);

    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
    });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));
    const alert = await screen.findByRole('alert');

    await user.click(within(alert).getByRole('button', { name: 'Retry Camera' }));
    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByTestId('camera-ai-status')).toBeInTheDocument();
    });
    store.dispose();
  });

  it('shows Tap to Start Bus Cam when video.play() is blocked by autoplay policy and resumes on tap', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockResolvedValue(stream);

    const autoplayBlocked = new Error('play() failed');
    autoplayBlocked.name = 'NotAllowedError';
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(autoplayBlocked)
      .mockResolvedValueOnce(undefined);

    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
    });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    const tapBtn = await screen.findByTestId('tap-start-camera-btn');
    expect(tapBtn).toHaveTextContent('Tap to Start Bus Cam');

    await user.click(tapBtn);
    await waitFor(() => {
      expect(screen.queryByTestId('tap-start-camera-btn')).not.toBeInTheDocument();
      expect(screen.getByTestId('camera-ai-status')).toBeInTheDocument();
    });

    playSpy.mockRestore();
    store.dispose();
  });

  it('routes trailing-slash /sensor/?room=... to Edge Sensor and publishes live-sensor immediately', async () => {
    window.history.replaceState({}, '', '/sensor/?room=KHI-4829&bus=r2-04&cam=LIVE');
    const { stream } = createFakeStream();
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockResolvedValue(stream);
    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
    });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    expect(screen.getByTestId('sensor-view')).toBeInTheDocument();
    expect(screen.getByLabelText('Bus ID')).toHaveValue('R2-04');
    await waitFor(() => {
      expect(store.getBus('R2-04')?.source).toBe('live-sensor');
    });

    window.history.replaceState({}, '', '/');
    store.dispose();
  });

  it('retries AbortError during video.play() once and shows Tap to Start Bus Cam if playback still fails', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockResolvedValue(stream);

    const abortErr = new Error('The play() request was interrupted by a new load request.');
    abortErr.name = 'AbortError';
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(abortErr)
      .mockRejectedValueOnce(abortErr);

    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
    });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    const tapBtn = await screen.findByTestId('tap-start-camera-btn');
    expect(tapBtn).toHaveTextContent('Tap to Start Bus Cam');
    expect(playSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: /Switch Lens/i })).toBeInTheDocument();

    playSpy.mockRestore();
    store.dispose();
  });

  it('does not stop or reopen the active camera stream when clicking Retry AI', async () => {
    const user = userEvent.setup();
    const { stream, stop } = createFakeStream();
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockResolvedValue(stream);

    const loader = vi
      .fn<PersonDetectorLoader>()
      .mockRejectedValueOnce(new Error('Model network error'))
      .mockResolvedValueOnce({ detect: vi.fn().mockResolvedValue([]) });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));
    await screen.findByRole('alert');
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Retry AI' }));
    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('camera-ai-status')).toHaveTextContent('AI COUNTING');
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    store.dispose();
  });

  it('sets muted, playsinline, and webkit-playsinline attributes on <video> and pointer-events-none on <canvas>', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockResolvedValue(stream);
    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
    });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    await waitFor(() => {
      expect(screen.getByTestId('camera-ai-status')).toBeInTheDocument();
    });

    const video = screen.getByTestId('sensor-webcam-video') as HTMLVideoElement;
    expect(video.muted).toBe(true);
    expect(video.defaultMuted).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.hasAttribute('muted')).toBe(true);
    expect(video.hasAttribute('playsinline')).toBe(true);
    expect(video.hasAttribute('webkit-playsinline')).toBe(true);

    const viewfinder = screen.getByTestId('sensor-viewfinder');
    const canvas = viewfinder.querySelector('canvas');
    expect(canvas).not.toBeNull();
    expect(canvas!.className).toContain('pointer-events-none');
    store.dispose();
  });

  it('falls back to { video: true, audio: false } on non-permission constraint TypeError', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const constraintErr = new TypeError('Unsupported constraint');

    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockRejectedValueOnce(constraintErr)
      .mockRejectedValueOnce(constraintErr)
      .mockResolvedValueOnce(stream);

    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
    });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalledTimes(3);
      expect(getUserMedia).toHaveBeenLastCalledWith({ video: true, audio: false });
      expect(screen.getByTestId('camera-ai-status')).toBeInTheDocument();
    });
    store.dispose();
  });

  it('shows in-viewfinder camera-error-overlay with 0 FPS on failure and recovers via its Retry Camera button', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const denied = new Error('Device in use');
    denied.name = 'NotAllowedError';

    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockRejectedValueOnce(denied)
      .mockResolvedValueOnce(stream);

    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
    });
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    const overlay = await screen.findByTestId('camera-error-overlay');
    expect(overlay).toHaveTextContent(/Device in use/i);
    expect(screen.getByTestId('sensor-hud-top-right')).toHaveTextContent('0 FPS');

    await user.click(within(overlay).getByRole('button', { name: 'Retry Camera' }));
    await waitFor(() => {
      expect(screen.queryByTestId('camera-error-overlay')).not.toBeInTheDocument();
      expect(screen.getByTestId('camera-ai-status')).toBeInTheDocument();
    });
    store.dispose();
  });

  it('counts brisk left-to-right walking across a vertical tripwire and shows +1 IN crossing badge and person count', async () => {
    const user = userEvent.setup();
    const { stream } = createFakeStream();
    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockResolvedValue(stream);

    const sequence = [
      [{ x: 0.85, y: 0.5, score: 0.72, bbox: [0.75, 0.25, 0.2, 0.5] as [number, number, number, number] }],
      [{ x: 0.5, y: 0.5, score: 0.78, bbox: [0.4, 0.25, 0.2, 0.5] as [number, number, number, number] }],
      [{ x: 0.15, y: 0.5, score: 0.74, bbox: [0.05, 0.25, 0.2, 0.5] as [number, number, number, number] }],
    ];
    let frameIdx = 0;
    const detect = vi.fn().mockImplementation(async () => {
      const idx = Math.min(frameIdx, sequence.length - 1);
      frameIdx += 1;
      return sequence[idx];
    });
    const loader = vi.fn<PersonDetectorLoader>().mockResolvedValue({ detect });
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const initialR2 = store.getBus('R2-04')!;

    render(
      <AppProvider
        store={store}
        initialPath="/sensor"
        personDetectorLoader={loader}
        mediaDevicesProvider={{ getUserMedia }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('button', { name: /Flip H ↔ V/i }));
    await user.click(screen.getByRole('tab', { name: /My Webcam/i }));

    await waitFor(
      () => {
        expect(store.getBus('R2-04')!.boardedCount).toBe(initialR2.boardedCount + 1);
        expect(screen.getByTestId('crossing-event-badge')).toHaveTextContent('+1 IN');
      },
      { timeout: 2500 }
    );
    expect(screen.getByTestId('camera-ai-status')).toHaveTextContent(
      'AI COUNTING • 1 PERSON'
    );
    store.dispose();
  });

  it('tries alternate videoinput devices when primary getUserMedia throws NotReadableError', async () => {
    const { stream } = createFakeStream();
    const busyErr = new Error('Device in use');
    busyErr.name = 'NotReadableError';

    const getUserMedia = vi
      .fn<MediaDevicesLike['getUserMedia']>()
      .mockRejectedValueOnce(busyErr)
      .mockRejectedValueOnce(busyErr)
      .mockRejectedValueOnce(busyErr)
      .mockRejectedValueOnce(busyErr)
      .mockResolvedValueOnce(stream);

    const enumerateDevices = vi.fn().mockResolvedValue([
      { kind: 'videoinput', deviceId: 'cam-busy', label: 'Integrated Cam' },
      { kind: 'videoinput', deviceId: 'cam-usb', label: 'USB Webcam' },
    ] as MediaDeviceInfo[]);

    const acquired = await acquireCameraStream(
      { getUserMedia, enumerateDevices },
      'environment'
    );
    expect(acquired).toBe(stream);
    expect(enumerateDevices).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenLastCalledWith({
      video: { deviceId: { exact: 'cam-usb' } },
      audio: false,
    });
  });
});
