import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';
import { clearGeocodeCache } from '../services/geocoder';
import { AppProvider } from '../state/AppProvider';
import { createLocalTelemetryStore } from '../store/telemetryStore';

describe('Plan Trip Multi-Leg Routing, Feeder Legs, Fair Rickshaw & Verdict', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearGeocodeCache();
  });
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

  it('lets users type dynamic Karachi areas without hijacking input and plans the trip', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const mockRoad = vi.fn(async () => ({ distanceKm: 11.2, source: 'osrm' as const }));

    render(
      <AppProvider store={store} roadDistanceFetcher={mockRoad} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: 'Plan Trip' }));

    const originInput = screen.getByLabelText('Origin');
    await user.click(originInput);
    await user.click(screen.getByRole('button', { name: 'Clear origin' }));
    await user.type(originInput, 'Tariq Road');
    expect(originInput).toHaveValue('Tariq Road');
    const originList = screen.getByRole('listbox', { name: 'Origin suggestions' });
    await user.click(within(originList).getByRole('button', { name: /Tariq Road/i }));

    const destInput = screen.getByLabelText('Destination');
    await user.click(destInput);
    await user.click(screen.getByRole('button', { name: 'Clear destination' }));
    await user.type(destInput, 'LuckyOne Mall');
    expect(destInput).toHaveValue('LuckyOne Mall');
    const destList = screen.getByRole('listbox', { name: 'Destination suggestions' });
    await user.click(within(destList).getByRole('button', { name: /LuckyOne Mall/i }));

    expect(screen.getByTestId('origin-feeder-leg')).toHaveTextContent('feeder rickshaw');
    expect(screen.getByTestId('destination-feeder-leg')).toHaveTextContent('LuckyOne Mall');
    store.dispose();
  });

  it('supports live Nominatim geocoding search and replacing a dynamic override with another place', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const target = String(url);
      if (target.includes('nominatim.openstreetmap.org')) {
        return new Response(
          JSON.stringify([
            { lat: '24.8995', lon: '67.0725', name: 'Unique Karachi Cafe' },
          ]),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    const store = createLocalTelemetryStore({ createChannel: () => null });
    const mockRoad = vi.fn(async () => ({ distanceKm: 8.5, source: 'osrm' as const }));

    render(
      <AppProvider store={store} roadDistanceFetcher={mockRoad} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('tab', { name: 'Plan Trip' }));

    const originInput = screen.getByLabelText('Origin');
    await user.click(originInput);
    await user.click(screen.getByRole('button', { name: 'Clear origin' }));
    await user.type(originInput, 'Unique Karachi');

    const originList = screen.getByRole('listbox', { name: 'Origin suggestions' });
    const geocodedBtn = await within(originList).findByRole('button', {
      name: /Unique Karachi Cafe/i,
    });
    await user.click(geocodedBtn);
    expect(originInput).toHaveValue('Unique Karachi Cafe');
    expect(fetchSpy).toHaveBeenCalled();

    // Now replace the dynamic override with a different Karachi place
    await user.click(originInput);
    await user.click(screen.getByRole('button', { name: 'Clear origin' }));
    await user.type(originInput, 'Tariq Road');
    const nextList = screen.getByRole('listbox', { name: 'Origin suggestions' });
    await user.click(within(nextList).getByRole('button', { name: /Tariq Road/i }));
    expect(originInput).toHaveValue('Tariq Road');
    store.dispose();
  });

  it('switches dynamically between multiple route alternatives when available', async () => {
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

    const tabs = await screen.findByTestId('trip-option-tabs');
    const optionButtons = within(tabs).getAllByRole('button');
    expect(optionButtons.length).toBeGreaterThan(1);
    expect(optionButtons[0]).toHaveAttribute('aria-pressed', 'true');

    await user.click(optionButtons[1]);
    await waitFor(() => {
      expect(optionButtons[1]).toHaveAttribute('aria-pressed', 'true');
      expect(optionButtons[0]).toHaveAttribute('aria-pressed', 'false');
    });
    store.dispose();
  });
});
