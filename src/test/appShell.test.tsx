import { StrictMode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';
import { AppProvider } from '../state/AppProvider';
import { createLocalTelemetryStore } from '../store/telemetryStore';

describe('BusBuddy App Shell & Live 4-Bus Corridor Map', () => {
  it('renders 4 live buses immediately at second 0 on the offline transit canvas fallback', () => {
    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider store={store} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    expect(screen.getByTestId('offline-transit-canvas')).toBeInTheDocument();
    expect(screen.getByTestId('bus-marker-GL-02')).toBeInTheDocument();
    expect(screen.getByTestId('bus-marker-R1-07')).toBeInTheDocument();
    expect(screen.getByTestId('bus-marker-R2-04')).toBeInTheDocument();
    expect(screen.getByTestId('bus-marker-R3-03')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    store.dispose();
  });

  it('toggles Obsidian Dark and Daylight mode syncing <meta name="color-scheme">', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider store={store} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    const toggle = screen.getByRole('button', { name: /Switch to Daylight Mode/i });
    await user.click(toggle);

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(
      document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content
    ).toBe('light');
    store.dispose();
  });

  it('toggles optional bilingual EN+اردو subtitles cleanly', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider store={store} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    const langToggle = screen.getByRole('button', { name: /Toggle bilingual/i });
    expect(langToggle).toHaveTextContent('EN');
    await user.click(langToggle);
    expect(langToggle).toHaveTextContent('EN+اردو');
    expect(screen.getByTestId('offline-transit-canvas')).toHaveTextContent('بلوچ کالونی');
    store.dispose();
  });

  it('navigates across /, /sensor, /control, and /demo without dropping live store state', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider store={store} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Edge Sensor' }));
    expect(screen.getByTestId('sensor-view')).toHaveTextContent(
      'Edge Sensor Studio'
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Control Room' }));
    expect(screen.getByTestId('control-view')).toHaveTextContent(
      'Transit Control Room'
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Judge Split' }));
    expect(screen.getByTestId('demo-view')).toHaveTextContent(
      'Judge Split-Screen Demo'
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Commuter' }));
    expect(screen.getByTestId('offline-transit-canvas')).toBeInTheDocument();
    store.dispose();
  });

  it('keeps BroadcastChannel working across StrictMode remount, navigation, Reset Demo, and Relief Dispatch', async () => {
    const user = userEvent.setup();
    class StrictBroadcastChannel {
      name: string;
      closed = false;
      onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
      constructor(name: string) {
        this.name = name;
      }
      postMessage(_msg: unknown) {
        if (this.closed) {
          throw new DOMException('Channel is closed', 'InvalidStateError');
        }
      }
      close() {
        this.closed = true;
      }
    }

    vi.stubGlobal('BroadcastChannel', StrictBroadcastChannel);
    try {
      window.history.pushState({}, '', '/');
      render(
        <StrictMode>
          <AppProvider disableReplayInterval>
            <AppShell />
          </AppProvider>
        </StrictMode>
      );

      // Navigate across all 4 routes
      await user.click(screen.getByRole('button', { name: 'Edge Sensor' }));
      expect(screen.getByTestId('sensor-view')).toBeInTheDocument();

      // Pack R2-04 so Control Room shows an overcrowding alert with Dispatch Relief Bus
      const rushBtn = screen.getByRole('button', { name: /\+15/i });
      await user.click(rushBtn);
      await user.click(rushBtn);
      // Allow EdgeSensorView's 1s trailing telemetry burst to flush before unmounting /sensor
      await new Promise((resolve) => setTimeout(resolve, 1150));

      await user.click(screen.getByRole('button', { name: 'Control Room' }));
      expect(screen.getByTestId('control-view')).toBeInTheDocument();

      // Dispatch Relief Bus and Reset Demo must succeed without throwing Channel is closed
      const dispatchBtn = await waitFor(
        () => screen.getByRole('button', { name: /Dispatch Relief Bus/i }),
        { timeout: 2500 }
      );
      await user.click(dispatchBtn);
      expect(
        screen.getByRole('button', { name: /Relief Dispatched/i })
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Reset Demo' }));
      expect(screen.getByTestId('live-fleet-table')).not.toHaveTextContent('R2-RELIEF');

      await user.click(screen.getByRole('button', { name: 'Judge Split' }));
      expect(screen.getByTestId('demo-view')).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
