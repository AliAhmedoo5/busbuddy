import { useApp } from './state/AppProvider';
import { TopNavBar } from './components/TopNavBar';
import { CommuterView } from './views/CommuterView';

function ViewPlaceholder({
  title,
  description,
  testId,
}: {
  title: string;
  description: string;
  testId: string;
}) {
  const { buses } = useApp();
  return (
    <section
      className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 p-4 sm:p-6"
      data-testid={testId}
    >
      <h1 className="font-display text-2xl font-bold">{title}</h1>
      <div className="surface-card rounded-xl p-5">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          {description}
        </p>
        <p className="font-mono-tabular mt-3 text-sm font-semibold">
          Live fleet connected: {buses.length} active buses
        </p>
      </div>
    </section>
  );
}

export function AppShell() {
  const { currentPath } = useApp();

  return (
    <div className="app-shell">
      <TopNavBar />
      <main className="flex flex-1 flex-col">
        {currentPath === '/' && <CommuterView />}
        {currentPath === '/sensor' && (
          <ViewPlaceholder
            title="Edge Sensor Studio"
            description="Privacy-first on-device doorway counting studio. Arrives in Batch 2."
            testId="sensor-view-placeholder"
          />
        )}
        {currentPath === '/control' && (
          <ViewPlaceholder
            title="Transit Control Room"
            description="Fleet alerts, live telemetry stream, and relief dispatch console. Arrives in Batch 3."
            testId="control-view-placeholder"
          />
        )}
        {currentPath === '/demo' && (
          <ViewPlaceholder
            title="Judge Split-Screen Demo"
            description="Side-by-side Edge Sensor and Commuter App demo with QR Pairing Room. Arrives in Batch 3."
            testId="demo-view-placeholder"
          />
        )}
      </main>
    </div>
  );
}

export default AppShell;
