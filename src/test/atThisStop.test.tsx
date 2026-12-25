import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppShell } from '../App';
import { STOPS } from '../domain/catalog';
import { AppProvider } from '../state/AppProvider';
import { createLocalTelemetryStore } from '../store/telemetryStore';

describe('At This Stop Live Arrival Board', () => {
  it('shows Towards <Terminal> headsigns, Pink Bus Route only on R2/R3/R9, and Scheduled Est. on R9', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider store={store} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('button', { name: 'At Baloch Colony Stop' }));

    const r1Card = screen.getByTestId('arrival-card-R1');
    const r2Card = screen.getByTestId('arrival-card-R2');
    const r9Card = screen.getByTestId('arrival-card-R9');

    expect(within(r2Card).getByText(/Towards Indus Hospital/i)).toBeInTheDocument();
    expect(within(r2Card).getByText('Pink Bus Route')).toBeInTheDocument();
    expect(within(r9Card).getByText('Pink Bus Route')).toBeInTheDocument();
    expect(within(r9Card).getByText('Scheduled Est.')).toBeInTheDocument();
    expect(within(r1Card).queryByText('Pink Bus Route')).not.toBeInTheDocument();
    store.dispose();
  });

  it('filters arrivals by Outbound and Inbound direction', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider store={store} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Inbound' }));
    expect(screen.getByText(/Towards Khokhrapar/i)).toBeInTheDocument();
    expect(screen.getByText(/Towards Power House Chowrangi/i)).toBeInTheDocument();
    store.dispose();
  });

  it('shows Live Verified freshness, At Stop status, Overloaded (+X), and always-dark LED badge in Daylight Mode', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    const r2 = store.getBus('R2-04')!;
    const bc = STOPS['baloch-colony'];

    store.publishBus({
      ...r2,
      lat: bc.lat,
      lng: bc.lng,
      speedKmh: 0,
      occupancy: 91,
      source: 'live-sensor',
      timestamp: Date.now(),
    });

    render(
      <AppProvider store={store} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    await user.click(screen.getByRole('button', { name: /Switch to Daylight Mode/i }));
    expect(document.documentElement.dataset.theme).toBe('light');

    const r2Card = screen.getByTestId('arrival-card-R2');
    expect(within(r2Card).getByText('AT STOP')).toBeInTheDocument();
    expect(within(r2Card).getByText('At Stop: Baloch Colony')).toBeInTheDocument();
    expect(within(r2Card).getByText(/Live Verified \(\d+s ago\)/i)).toBeInTheDocument();
    expect(within(r2Card).getByText('Overloaded (+11)')).toBeInTheDocument();
    expect(within(r2Card).getByTestId('led-eta-badge')).toHaveClass('hardware-led');
    expect(within(r2Card).getByTestId('silhouette-pbs')).toBeInTheDocument();
    store.dispose();
  });

  it('renders articulated silhouette on Green Line arrivals', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });
    render(
      <AppProvider store={store} disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    const select = screen.getByLabelText(/Selected Stop/i);
    await user.selectOptions(select, 'five-star');
    const glCard = screen.getByTestId('arrival-card-GL');
    expect(within(glCard).getByTestId('silhouette-green-line')).toBeInTheDocument();
    expect(within(glCard).getByText(/Towards Numaish/i)).toBeInTheDocument();
    store.dispose();
  });
});
