import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppShell } from '../App';
import { AppProvider } from '../state/AppProvider';
import { createLocalTelemetryStore } from '../store/telemetryStore';

describe('Edge Sensor Studio (/sensor)', () => {
  it('keeps the CCTV HUD always dark even when Daylight Mode is enabled', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider store={store} initialPath="/sensor" disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    const hud = screen.getByTestId('sensor-hud');
    const ledStrip = screen.getByTestId('sensor-led-strip');
    expect(hud.style.colorScheme).toBe('only dark');
    expect(ledStrip.style.colorScheme).toBe('only dark');
    expect(screen.getByTestId('sensor-viewfinder').style.aspectRatio).toBe('16 / 9');

    await user.click(screen.getByRole('button', { name: /Switch to Daylight Mode/i }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(hud.style.colorScheme).toBe('only dark');
    expect(ledStrip.style.colorScheme).toBe('only dark');
    expect(screen.getByTestId('sensor-telemetry-footer')).toHaveTextContent(
      /B Telemetry Packet • 0 B video uploaded/i
    );
    store.dispose();
  });

  it('defaults to Simulated Doorway with presets, pause, and tripwire toggles', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider store={store} initialPath="/sensor" disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    expect(screen.getByRole('tab', { name: /Simulated Doorway/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByTestId('tripwire-line')).toHaveAttribute(
      'data-orientation',
      'horizontal'
    );
    expect(screen.getByTestId('tripwire-in-badge')).toHaveTextContent('↑ IN');
    expect(screen.getByTestId('tripwire-out-badge')).toHaveTextContent('↓ OUT');

    // Toggle Rush Hour and Pause
    await user.click(screen.getByRole('button', { name: 'Rush Hour' }));
    expect(screen.getByRole('button', { name: 'Rush Hour' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await user.click(screen.getByRole('button', { name: /Pause/i }));
    expect(screen.getByRole('button', { name: /Resume/i })).toBeInTheDocument();

    // Flip H <-> V and Swap IN/OUT
    await user.click(screen.getByRole('button', { name: /Flip H ↔ V/i }));
    expect(screen.getByTestId('tripwire-line')).toHaveAttribute(
      'data-orientation',
      'vertical'
    );
    await user.click(screen.getByRole('button', { name: /Swap IN\/OUT/i }));
    expect(screen.getByTestId('tripwire-in-badge')).toHaveTextContent('→ IN');
    store.dispose();
  });

  it('updates occupancy immediately via Stage Overrides and publishes live-sensor to TelemetryStore', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const initialR2 = store.getBus('R2-04')!;

    render(
      <AppProvider store={store} initialPath="/sensor" disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Rush Hour +15' }));
    const updatedR2 = store.getBus('R2-04')!;
    expect(updatedR2.occupancy).toBe(initialR2.occupancy + 15);
    expect(updatedR2.source).toBe('live-sensor');
    expect(screen.getByTestId('sensor-hud-top-left')).toHaveTextContent(
      `ONBOARD: ${updatedR2.occupancy}/80`
    );
    expect(screen.getByTestId('stage-override-status')).toHaveTextContent(
      `ONBOARD: ${updatedR2.occupancy}/80`
    );
    expect(screen.getByTestId('stage-override-status')).toHaveTextContent(
      '(Rush Hour +15)'
    );

    // Switch to Commuter view and verify the live-sensor state propagated
    await user.click(screen.getByRole('button', { name: 'Commuter' }));
    expect(screen.getByTestId('offline-transit-canvas')).toBeInTheDocument();
    expect(store.getBus('R2-04')?.source).toBe('live-sensor');
    store.dispose();
  });

  it('supports switching corridor, direction, and Route Replay speed presets', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider store={store} initialPath="/sensor" disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.selectOptions(screen.getByLabelText('Corridor'), 'GL');
    expect(screen.getByLabelText('Bus ID')).toHaveValue('GL-02');
    expect(screen.getByTestId('sensor-hud-top-left')).toHaveTextContent('/150');

    await user.click(screen.getByRole('button', { name: 'Stopped' }));
    expect(screen.getByTestId('sensor-hud-top-right')).toHaveTextContent(
      '0 km/h (At Rest)'
    );

    await user.selectOptions(screen.getByLabelText('Direction'), 'inbound');
    expect(screen.getByTestId('sensor-led-strip')).toHaveTextContent('SURJANI TOWN');
    store.dispose();
  });
});
