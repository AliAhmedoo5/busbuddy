import { CloudRain, Moon, QrCode, RotateCcw, Sun } from 'lucide-react';
import type { AppView } from '../domain/types';
import { useApp } from '../state/AppProvider';

const NAV_TABS: Array<{ path: AppView; label: string }> = [
  { path: '/', label: 'Commuter' },
  { path: '/sensor', label: 'Edge Sensor' },
  { path: '/control', label: 'Control Room' },
  { path: '/demo', label: 'Judge Split' },
];

export function TopNavBar() {
  const {
    currentPath,
    navigate,
    theme,
    toggleTheme,
    languageMode,
    toggleLanguageMode,
    weather,
    resetDemo,
    setPairModalOpen,
  } = useApp();

  return (
    <header
      className="surface-card sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4"
      style={{
        paddingBlockStart: 'max(0.5rem, env(safe-area-inset-top))',
      }}
    >
      <button
        type="button"
        onClick={() => navigate('/')}
        className="touch-target flex items-center gap-2 rounded-lg text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
      >
        <span
          className="inline-flex items-center gap-1 rounded-md border px-1.5 py-1"
          style={{
            backgroundColor: '#0A0D10',
            borderColor: '#263040',
          }}
          aria-hidden="true"
        >
          <span
            className="inline-block size-2.5 rounded-full"
            style={{ backgroundColor: 'var(--fleet-pbs-red)' }}
          />
          <span
            className="inline-block size-2.5 rounded-full"
            style={{ backgroundColor: 'var(--fleet-green-line)' }}
          />
        </span>
        <span className="font-display text-base font-bold tracking-tight sm:text-lg">
          BusBuddy{' '}
          <span
            className="font-mono-tabular text-[0.6875rem] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            Karachi
          </span>
        </span>
      </button>

      <nav
        aria-label="Primary"
        className="flex flex-wrap items-center gap-1"
      >
        {NAV_TABS.map((tab) => {
          const isActive = currentPath === tab.path;
          return (
            <button
              key={tab.path}
              type="button"
              onClick={() => navigate(tab.path)}
              aria-current={isActive ? 'page' : undefined}
              className="touch-target min-block-size rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 sm:text-sm"
              style={{
                backgroundColor: isActive
                  ? 'var(--fleet-green-line-badge)'
                  : 'var(--surface-interactive)',
                borderColor: isActive
                  ? 'var(--fleet-green-line)'
                  : 'var(--border-hairline)',
                color: isActive ? '#FFFFFF' : 'var(--text-primary)',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className="surface-interactive inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium"
          data-testid="weather-pill"
          title={weather.isFallback ? 'Cached fallback weather' : 'Live Open-Meteo Karachi weather'}
        >
          <CloudRain className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="font-mono-tabular">{Math.round(weather.temperatureC)}°C</span>
          <span style={{ color: 'var(--text-secondary)' }}>{weather.conditionLabel}</span>
          {weather.rainBufferMin > 0 ? (
            <span
              className="font-mono-tabular rounded px-1 text-[0.6875rem] font-semibold"
              style={{ backgroundColor: '#F59E0B', color: '#0B0E11' }}
            >
              +{weather.rainBufferMin}m rain
            </span>
          ) : null}
        </span>

        <button
          type="button"
          onClick={toggleLanguageMode}
          aria-pressed={languageMode === 'en-ur'}
          aria-label="Toggle bilingual English and Urdu labels"
          className="touch-target surface-interactive rounded-md px-2.5 py-1.5 text-xs font-semibold"
        >
          {languageMode === 'en' ? 'EN' : 'EN+اردو'}
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={
            theme === 'dark' ? 'Switch to Daylight Mode' : 'Switch to Dark Mode'
          }
          aria-pressed={theme === 'light'}
          className="touch-target surface-interactive inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Daylight</span>
            </>
          ) : (
            <>
              <Moon className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Dark</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => setPairModalOpen(true)}
          className="touch-target inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--fleet-green-line-badge)',
            borderColor: 'var(--fleet-green-line)',
            color: '#FFFFFF',
          }}
        >
          <QrCode className="size-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Pair Phone</span>
        </button>

        <button
          type="button"
          onClick={resetDemo}
          className="touch-target surface-interactive inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold"
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Reset Demo</span>
        </button>
      </div>
    </header>
  );
}
