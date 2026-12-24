import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '../App';
import { countWords } from '../domain/assistantEngine';
import { AppProvider } from '../state/AppProvider';
import { createLocalTelemetryStore } from '../store/telemetryStore';
import { handleChatRequest } from '../server/chatHandler';
import { fetchKarachiWeather } from '../services/weather';
import { fetchRoadDistanceKm } from '../services/rickshaw';

describe('Cross-view 4-view app seam, accessibility & resilience audit (#10)', () => {
  it('runs full cross-view journey: / -> /sensor overload -> / SWITCH verdict -> /control Dispatch Relief -> /demo -> Reset Demo', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider store={store} initialPath="/" disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    // 1. Start on / with 4 live buses and initial WAIT verdict for Naya Nazimabad -> Zaitoon Ashraf IT Park
    expect(screen.getAllByTestId(/^bus-marker-/)).toHaveLength(4);
    await user.click(
      screen.getByRole('button', { name: 'Naya Nazimabad → Zaitoon Ashraf IT Park' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('verdict-banner-WAIT')).toBeInTheDocument();
    });

    // 2. Navigate to /sensor and push R2-04 into Overloaded (+2)
    await user.click(screen.getByRole('button', { name: 'Edge Sensor' }));
    expect(screen.getByTestId('sensor-view')).toBeInTheDocument();
    const rushBtn = screen.getByRole('button', { name: /Rush Hour \+15/i });
    await user.click(rushBtn);
    await user.click(rushBtn);

    await waitFor(
      () => {
        expect(store.getBus('R2-04')?.occupancy).toBe(82);
      },
      { timeout: 2500 }
    );

    // 3. Return to / and verify Verdict shifted WAIT -> SWITCH + Live Verified on At This Stop
    await user.click(screen.getByRole('button', { name: 'Commuter' }));
    await waitFor(() => {
      expect(screen.getByTestId('verdict-banner-SWITCH')).toBeInTheDocument();
      expect(screen.getByTestId('verdict-banner-SWITCH')).toHaveTextContent(
        /Overloaded \(\+2\)/i
      );
    });
    await user.click(screen.getByRole('button', { name: 'At Baloch Colony Stop' }));
    expect(screen.getByTestId('arrival-card-R2')).toHaveTextContent(/Live Verified/i);
    expect(screen.getByTestId('arrival-card-R2')).toHaveTextContent(/Overloaded \(\+2\)/i);

    // 4. Navigate to /control, confirm critical role="alert", and Dispatch Relief Bus
    await user.click(screen.getByRole('button', { name: 'Control Room' }));
    expect(screen.getByTestId('control-view')).toBeInTheDocument();
    const alerts = screen.getAllByRole('alert');
    expect(alerts.some((el) => /R2-04/i.test(el.textContent ?? ''))).toBe(true);

    const dispatchBtn = screen.getByRole('button', { name: 'Dispatch Relief Bus' });
    await user.click(dispatchBtn);
    expect(
      screen.getByRole('button', { name: /Relief Dispatched \(R2-RELIEF\)/i })
    ).toBeDisabled();
    expect(screen.getByTestId('live-fleet-table')).toHaveTextContent('R2-RELIEF');
    expect(screen.getByTestId('live-fleet-table')).toHaveTextContent('0/80');

    // 5. Navigate to /demo and confirm left sensor + right commuter + voice dock + QR dialog
    await user.click(screen.getByRole('button', { name: 'Judge Split' }));
    expect(screen.getByTestId('demo-sensor-pane')).toBeInTheDocument();
    expect(screen.getByTestId('demo-commuter-pane')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('demo-commuter-pane')).getByTestId('gemini-voice-dock')
    ).toBeInTheDocument();

    // 6. Reset Demo clears relief bus, resets R2-04 to 52/80, clears Overcrowding alert, restores WAIT
    await user.click(
      within(screen.getByTestId('demo-view')).getByRole('button', {
        name: 'Reset Demo',
      })
    );
    expect(store.getBus('R2-RELIEF')).toBeUndefined();
    expect(store.getBus('R2-04')?.occupancy).toBe(52);

    await user.click(screen.getByRole('button', { name: 'Commuter' }));
    await user.click(
      screen.getByRole('button', { name: 'Naya Nazimabad → Zaitoon Ashraf IT Park' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('verdict-banner-WAIT')).toBeInTheDocument();
    });

    store.dispose();
  }, 30000);

  it('satisfies DESIGN.md accessibility, landmarks, always-dark hardware surfaces, and CSS contracts', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });

    render(
      <AppProvider store={store} initialPath="/" disableReplayInterval>
        <AppShell />
      </AppProvider>
    );

    // Landmarks & single h1 across every view
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();

    for (const label of ['Commuter', 'Edge Sensor', 'Control Room', 'Judge Split']) {
      await user.click(screen.getByRole('button', { name: label }));
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    }

    // Daylight Mode keeps always-dark hardware LED and CCTV HUD locked
    await user.click(screen.getByRole('button', { name: 'Switch to Daylight Mode' }));
    expect(
      document.querySelector('meta[name="color-scheme"]')?.getAttribute('content')
    ).toBe('light');

    await user.click(screen.getByRole('button', { name: 'Edge Sensor' }));
    expect(screen.getByTestId('sensor-hud')).toHaveStyle('color-scheme: only dark');
    expect(screen.getByTestId('sensor-led-strip')).toHaveStyle('color-scheme: only dark');

    await user.click(screen.getByRole('button', { name: 'Commuter' }));
    expect(screen.getAllByTestId('led-eta-badge')[0]).toHaveStyle('color-scheme: only dark');

    // Non-color-only Crowd Tier badge (segmented bar role="img" + text + icons)
    expect(screen.getAllByRole('img', { name: /Occupancy \d+ of \d+/i }).length).toBeGreaterThan(0);

    // CSS contract audit (Tailwind v4 import order, 100dvh, safe-area, 44px, reduced motion, @container)
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    const urlImportIdx = css.indexOf("@import url(");
    const tailwindImportIdx = css.indexOf('@import "tailwindcss"');
    expect(urlImportIdx).toBeGreaterThanOrEqual(0);
    expect(tailwindImportIdx).toBeGreaterThan(urlImportIdx);
    expect(css).toContain('100dvh');
    expect(css).toContain('env(safe-area-inset-bottom)');
    expect(css).toContain('@media (pointer: coarse)');
    expect(css).toContain('44px');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('container-type: inline-size');
    expect(css).toContain('@container');
    expect(css).toContain('forced-colors: active');

    store.dispose();
  });

  it('verifies graceful fallbacks for all 6 external dependencies in the resilience matrix', async () => {
    const user = userEvent.setup();
    const store = createLocalTelemetryStore({ createChannel: () => null });

    // 1. OSRM failure -> Haversine * 1.3 fallback
    const osrmFallback = await fetchRoadDistanceKm(
      { lat: 24.9564, lng: 67.0241 },
      { lat: 24.8617, lng: 67.0736 },
      { fetchImpl: vi.fn(async () => { throw new Error('OSRM offline'); }) }
    );
    expect(osrmFallback.source).toBe('haversine-fallback');
    expect(osrmFallback.distanceKm).toBeGreaterThan(5);

    // 2. Open-Meteo failure -> cached clear weather (rainBufferMin = 0)
    const weatherFallback = await fetchKarachiWeather({
      fetchImpl: vi.fn(async () => { throw new Error('Weather offline'); }),
    });
    expect(weatherFallback.isFallback).toBe(true);
    expect(weatherFallback.rainBufferMin).toBe(0);
    expect(weatherFallback.conditionLabel).toBe('Clear');

    // 4. Gemini missing key -> instant deterministic <=35-word reply (EN + Urdu)
    const geminiFallback = await handleChatRequest(
      { text: 'نیا ناظم آباد سے زیتون اشرف آئی ٹی پارک', buses: store.getBuses() },
      { apiKey: null }
    );
    expect(geminiFallback.source).toBe('fallback');
    expect(geminiFallback.fallbackReason).toBe('missing-key');
    expect(countWords(geminiFallback.reply)).toBeLessThanOrEqual(35);

    // Render full app with failing weather, failing webcam, no Firebase, no WebGL
    render(
      <AppProvider
        store={store}
        initialPath="/"
        firebaseConfig={null}
        weatherFetcher={async () => {
          throw new Error('Open-Meteo down');
        }}
        personDetectorLoader={async () => ({
          detect: async () => [],
        })}
        mediaDevicesProvider={{
          getUserMedia: async () => {
            throw new Error('Permission denied');
          },
        }}
        disableReplayInterval
      >
        <AppShell />
      </AppProvider>
    );

    // 3. OpenFreeMap blocked / no WebGL -> OfflineTransitCanvas
    expect(screen.getByTestId('offline-transit-canvas')).toBeInTheDocument();
    expect(screen.getByTestId('weather-pill')).toHaveTextContent('29°C');
    expect(screen.getByTestId('weather-pill')).toHaveTextContent('Clear');

    // 5. Webcam failure -> inline role="alert" + switch back to Simulated Doorway
    await user.click(screen.getByRole('button', { name: 'Edge Sensor' }));
    await user.click(screen.getByRole('tab', { name: 'My Webcam' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Permission denied/i);
    });
    await user.click(screen.getByRole('button', { name: 'Switch to Simulated Doorway' }));
    expect(screen.getByRole('tab', { name: 'Simulated Doorway' })).toHaveAttribute(
      'aria-selected',
      'true'
    );

    // 6. Missing Firebase config -> isolated Local BroadcastChannel mode in QR modal
    await user.click(screen.getByRole('button', { name: /Pair Phone/i }));
    expect(screen.getByTestId('qr-sync-mode')).toHaveTextContent('Local BroadcastChannel');

    store.dispose();
  });
});
