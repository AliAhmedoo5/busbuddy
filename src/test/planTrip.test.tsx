import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';
import { AppProvider } from '../state/AppProvider';
import { createLocalTelemetryStore } from '../store/telemetryStore';

describe('Plan Trip Multi-Leg Routing, Feeder Legs, Fair Rickshaw & Verdict', () => {
  it('plans Naya Nazimabad -> Zaitoon Ashraf IT Park via scenario chip with Feeder Legs and 4m transfer', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const mockRoad = vi.fn(async () => ({ distanceKm: 12.4, source: 'osrm' as const }));

    render(
      <AppProvider store={store} roadDistanceFetcher={mockRoad} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(
      screen.getByRole('button', { name: 'Naya Nazimabad → Zaitoon Ashraf IT Park' })
    );

    expect(screen.getByTestId('origin-feeder-leg')).toHaveTextContent(
      '3.5 km feeder rickshaw'
    );
    expect(screen.getByTestId('destination-feeder-leg')).toHaveTextContent('0.3 km walk');
    expect(screen.getByTestId('trip-leg-GL')).toBeInTheDocument();
    expect(screen.getByTestId('trip-leg-R2')).toBeInTheDocument();
    expect(screen.getByTestId('fair-rickshaw-breakdown')).toHaveTextContent('12.4 km road');
    expect(screen.getByTestId('trip-result')).toHaveTextContent(/Transfer at Numaish/i);
    store.dispose();
  });

  it('plans University Rd -> Clifton via scenario chip end-to-end', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const mockRoad = vi.fn(async () => ({ distanceKm: 16.0, source: 'osrm' as const }));

    render(
      <AppProvider store={store} roadDistanceFetcher={mockRoad} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('button', { name: 'University Rd → Clifton' }));
    expect(screen.getByTestId('trip-leg-R3')).toBeInTheDocument();
    expect(screen.getByTestId('destination-feeder-leg')).toHaveTextContent(
      '3.2 km feeder rickshaw'
    );
    store.dispose();
  });

  it('live-updates Verdict from WAIT to SWITCH when R2-04 becomes Packed / Overloaded', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const mockRoad = vi.fn(async () => ({ distanceKm: 12.0, source: 'osrm' as const }));

    render(
      <AppProvider store={store} roadDistanceFetcher={mockRoad} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(
      screen.getByRole('button', { name: 'Naya Nazimabad → Zaitoon Ashraf IT Park' })
    );
    expect(screen.getByTestId('verdict-banner-WAIT')).toBeInTheDocument();

    act(() => {
      const r2 = store.getBus('R2-04')!;
      store.publishBus({ ...r2, occupancy: 78, source: 'live-sensor', timestamp: Date.now() });
    });

    expect(screen.getByTestId('verdict-banner-SWITCH')).toBeInTheDocument();
    store.dispose();
  });

  it('resolves Urdu script input and toggles mobile bottom sheet expand/collapse', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const mockRoad = vi.fn(async () => ({ distanceKm: 10.0, source: 'osrm' as const }));

    render(
      <AppProvider store={store} roadDistanceFetcher={mockRoad} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: 'Plan Trip' }));
    const destInput = screen.getByLabelText('Destination');
    await user.clear(destInput);
    await user.type(destInput, 'کلفٹن');

    expect(screen.getByTestId('destination-feeder-leg')).toHaveTextContent('Dolmen Mall Clifton');

    const collapseBtn = screen.getByRole('button', { name: /Collapse transit panel/i });
    await user.click(collapseBtn);
    expect(screen.getByRole('button', { name: /Expand transit panel/i })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    store.dispose();
  });
});
