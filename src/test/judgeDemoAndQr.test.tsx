import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';
import { AppProvider } from '../state/AppProvider';
import { createLocalTelemetryStore } from '../store/telemetryStore';
import type { RoomFirestoreTransport } from '../store/firestoreTransport';
import type { ControlState } from '../domain/types';

function makeNoopTransport(): RoomFirestoreTransport {
  return {
    subscribeBuses: (_roomId, onBuses) => {
      onBuses([]);
      return () => {};
    },
    subscribeControl: (_roomId, onControl) => {
      onControl({ resetEpoch: 0, reliefBuses: [] } satisfies ControlState);
      return () => {};
    },
    writeBus: vi.fn(async () => {}),
    writeControl: vi.fn(async () => {}),
    resetRoom: vi.fn(async () => {}),
  };
}

describe('Judge Split-Screen Demo (/demo) & QR Pairing Room modal (#08)', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('renders /demo with single h1 and left Edge Sensor + right Commuter panes syncing Stage Overrides live', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider store={store} initialPath="/demo" disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const sensorPane = screen.getByTestId('demo-sensor-pane');
    const commuterPane = screen.getByTestId('demo-commuter-pane');
    expect(sensorPane).toBeInTheDocument();
    expect(commuterPane).toBeInTheDocument();

    // Switch right pane to Baloch Colony arrival board (where R2-04 approaches)
    await user.click(
      within(commuterPane).getByRole('button', { name: 'At Baloch Colony Stop' })
    );

    // Push R2-04 occupancy up via Rush Hour +15 twice in left pane (52 -> 67 -> 82 Overloaded (+2))
    // Burst throttling flushes the second update within 1s
    const rushBtn = within(sensorPane).getByRole('button', { name: /Rush Hour \+15/i });
    await user.click(rushBtn);
    await user.click(rushBtn);

    await waitFor(
      () => {
        expect(store.getBus('R2-04')?.occupancy).toBe(82);
        expect(within(commuterPane).getByTestId('arrival-card-R2')).toHaveTextContent(
          /Overloaded \(\+2\)/i
        );
      },
      { timeout: 2500 }
    );

    // Reset Demo clears state cleanly across both panes
    await user.click(
      within(screen.getByTestId('demo-view')).getByRole('button', {
        name: 'Reset Demo',
      })
    );
    expect(store.getControlState().resetEpoch).toBe(1);
    expect(store.getBus('R2-04')?.occupancy).toBe(52);
    store.dispose();
  });

  it('opens native <dialog> QR Pairing Room modal with scannable URL, bus switcher, copy link, and Local BroadcastChannel indicator', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider
        store={store}
        initialPath="/demo"
        firebaseConfig={null}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    const dialog = screen.getByTestId('qr-pairing-modal') as HTMLDialogElement;
    expect(dialog.open).toBe(false);

    await user.click(
      within(screen.getByTestId('demo-view')).getByRole('button', {
        name: 'Pair Phone',
      })
    );
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('svg')).toBeInTheDocument();

    const urlInput = screen.getByTestId('qr-pairing-url') as HTMLInputElement;
    expect(urlInput.value).toMatch(/\/sensor\?room=KHI-[A-Z0-9]{4}&bus=R2-04&cam=live/);
    expect(screen.getByTestId('qr-sync-mode')).toHaveTextContent(
      'Local BroadcastChannel'
    );

    await user.click(screen.getByRole('button', { name: /GL-02/i }));
    expect(urlInput.value).toMatch(/bus=GL-02&cam=live/);

    await user.click(screen.getByRole('button', { name: /Copy Link/i }));
    expect(writeText).toHaveBeenCalledWith(urlInput.value);
    expect(screen.getByRole('button', { name: /Copied!/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(dialog.open).toBe(false);
    store.dispose();
  });

  it('shows Firebase Pairing Room indicator when Firebase transport is active', async () => {
    const user = userEvent.setup();
    const transport = makeNoopTransport();

    render(
      <AppProvider
        initialPath="/demo"
        initialRoomId="KHI-4829"
        firestoreTransport={transport}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    expect(screen.getByTestId('demo-sync-indicator')).toHaveTextContent(
      'Firebase Pairing Room • KHI-4829'
    );

    await user.click(
      within(screen.getByTestId('demo-view')).getByRole('button', {
        name: 'Pair Phone',
      })
    );
    expect(screen.getByTestId('qr-sync-mode')).toHaveTextContent(
      'Firebase Pairing Room'
    );
  });

  it('auto-joins Pairing Room and pre-fills bus identity and live camera on /sensor?room=...&bus=...&cam=live', () => {
    window.history.replaceState({}, '', '/sensor?room=KHI-4829&bus=GL-02&cam=live');
    const transport = makeNoopTransport();

    render(
      <AppProvider
        initialPath="/sensor"
        firestoreTransport={transport}
        personDetectorLoader={async () => ({ detect: async () => [] })}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    expect(screen.getByTestId('sensor-room-badge')).toHaveTextContent(
      'Room KHI-4829 • Firebase Sync'
    );
    expect(screen.getByLabelText('Bus ID')).toHaveValue('GL-02');
    expect(screen.getByLabelText('Corridor')).toHaveValue('GL');
    expect(screen.getByRole('tab', { name: 'My Webcam' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('warns on localhost/HTTP origin, allows custom HTTPS host, and shows live phone connection status', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const r2 = store.getBus('R2-04')!;

    render(
      <AppProvider
        store={store}
        initialPath="/demo"
        firebaseConfig={null}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    await user.click(
      within(screen.getByTestId('demo-view')).getByRole('button', {
        name: 'Pair Phone',
      })
    );

    expect(screen.getByTestId('qr-origin-warning')).toHaveTextContent(
      /Mobile Camera Needs HTTPS/i
    );
    expect(screen.getByTestId('qr-phone-status')).toHaveTextContent(
      /Waiting for phone scan/i
    );

    const hostInput = screen.getByTestId('qr-custom-origin');
    await user.clear(hostInput);
    await user.type(hostInput, 'https://busbuddy-karachi.vercel.app');

    expect(screen.queryByTestId('qr-origin-warning')).not.toBeInTheDocument();
    expect(
      (screen.getByTestId('qr-pairing-url') as HTMLInputElement).value
    ).toContain('https://busbuddy-karachi.vercel.app/sensor?room=');

    // Simulate a fresh live-sensor packet arriving for R2-04
    store.publishBus({
      ...r2,
      source: 'live-sensor',
      timestamp: Date.now(),
    });

    await waitFor(() => {
      expect(screen.getByTestId('qr-phone-status')).toHaveTextContent(
        /Phone Bus Cam Connected • Live/i
      );
    });

    store.dispose();
  });
});
