import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppShell } from '../App';
import { getCorridorPolyline, interpolateAlongPolyline } from '../domain/geo';
import { AppProvider } from '../state/AppProvider';
import { createLocalTelemetryStore } from '../store/telemetryStore';

describe('Transit Control Room (/control)', () => {
  it('renders KPI strip, Fleet Alerts (role="alert" on Overcrowding), stale dimming, fleet table, and packet stream', async () => {
    const user = userEvent.setup();
    const now = Date.now();
    const store = createLocalTelemetryStore({ createChannel: () => null, nowMs: now });

    // Seed overcrowding on R2-04 (72/80 = 90%)
    const r2 = store.getBus('R2-04')!;
    store.publishBus({
      ...r2,
      occupancy: 72,
      source: 'live-sensor',
      timestamp: now,
    });

    // Seed bunching bus R2-09 within ~400m of R2-04 same direction
    const poly = getCorridorPolyline('R2', r2.direction);
    const bunchPos = interpolateAlongPolyline(poly, 2.2);
    store.publishBus({
      ...r2,
      busId: 'R2-09',
      lat: bunchPos.lat,
      lng: bunchPos.lng,
      occupancy: 25,
      source: 'demo-replay',
      timestamp: now,
    });
    // Place R2-04 right behind R2-09 (~350m)
    const behindPos = interpolateAlongPolyline(poly, 1.85);
    store.publishBus({
      ...r2,
      lat: behindPos.lat,
      lng: behindPos.lng,
      occupancy: 72,
      source: 'live-sensor',
      timestamp: now,
    });

    // Seed stale sensor on R3-03 (> 30s old)
    const r3 = store.getBus('R3-03')!;
    store.publishBus({
      ...r3,
      timestamp: now - 48_000,
    });

    render(
      <AppProvider store={store} initialPath="/control" disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByTestId('control-kpi-strip')).toHaveTextContent('Active Buses');
    expect(screen.getByTestId('control-kpi-strip')).toHaveTextContent('Total Live Riders');
    expect(screen.getByTestId('control-kpi-strip')).toHaveTextContent('Open Fleet Alerts');
    expect(screen.getByTestId('control-kpi-strip')).toHaveTextContent('Corridor Health');

    // Critical overcrowding alert uses role="alert"
    const criticalAlert = screen.getByRole('alert');
    expect(criticalAlert).toHaveTextContent('R2-04 Overcrowding');

    // Bunching alert shows hold-trailing-bus recommendation
    const inbox = screen.getByTestId('fleet-alerts-inbox');
    expect(inbox).toHaveTextContent(/Hold trailing bus R2-04/i);

    // Stale bus marker dimmed to 50% opacity
    const staleMarker = screen.getByTestId('bus-marker-R3-03');
    expect(staleMarker).toHaveAttribute('data-stale', 'true');
    expect(staleMarker).toHaveAttribute('opacity', '0.5');

    // Live Fleet Table and Telemetry Packet Stream
    const table = screen.getByTestId('live-fleet-table');
    expect(within(table).getByText('R2-04')).toBeInTheDocument();
    expect(within(table).getByText(/Stale \d+s/i)).toBeInTheDocument();

    const stream = screen.getByTestId('telemetry-packet-stream');
    expect(stream).toHaveTextContent('0 B video uploaded');
    expect(stream).toHaveTextContent(/\d+ B/);

    // 1-click Dispatch Relief Bus spawns R2-RELIEF at 0/80 Seats Free and caps at 1 per corridor
    const dispatchBtn = within(criticalAlert).getByRole('button', {
      name: /Dispatch Relief Bus/i,
    });
    await user.click(dispatchBtn);

    const relief = store.getBus('R2-RELIEF');
    expect(relief).toBeDefined();
    expect(relief?.occupancy).toBe(0);
    expect(relief?.maxCapacity).toBe(80);
    expect(within(table).getByText('R2-RELIEF')).toBeInTheDocument();
    expect(
      within(screen.getByRole('alert')).getByRole('button', {
        name: /Relief Dispatched \(R2-RELIEF\)/i,
      })
    ).toBeDisabled();

    store.dispose();
  });
});
