import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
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
});
