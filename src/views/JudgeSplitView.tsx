import { QrCode, RotateCcw } from 'lucide-react';
import { CommuterView } from './CommuterView';
import { EdgeSensorView } from './EdgeSensorView';
import { useApp } from '../state/AppProvider';

export function JudgeSplitView() {
  const { roomId, syncMode, setPairModalOpen, resetDemo } = useApp();

  const syncLabel =
    syncMode === 'firebase' ? 'Firebase Pairing Room' : 'Local BroadcastChannel';

  return (
    <section
      className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-3 p-3 sm:p-4"
      data-testid="demo-view"
    >
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
        <div>
          <h1 className="font-display text-xl font-bold sm:text-2xl">
            Judge Split-Screen Demo
          </h1>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Live Edge Sensor doorway telemetry driving the reactive Commuter App in real time
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
            data-testid="demo-sync-indicator"
            style={{
              backgroundColor: 'var(--surface-interactive)',
              borderColor: syncMode === 'firebase' ? '#10B981' : '#F59E0B',
              color: syncMode === 'firebase' ? '#10B981' : '#F59E0B',
            }}
          >
            <span
              className="inline-block size-2 rounded-full"
              style={{
                backgroundColor: syncMode === 'firebase' ? '#10B981' : '#F59E0B',
              }}
              aria-hidden="true"
            />
            {syncLabel}
            {roomId ? ` • ${roomId}` : ''}
          </span>

          <button
            type="button"
            onClick={() => setPairModalOpen(true)}
            className="touch-target inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold text-white"
            style={{
              backgroundColor: 'var(--fleet-green-line-badge)',
              borderColor: 'var(--fleet-green-line)',
            }}
          >
            <QrCode className="size-4" aria-hidden="true" />
            Pair Phone
          </button>

          <button
            type="button"
            onClick={resetDemo}
            className="touch-target surface-interactive inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            Reset Demo
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div
          className="split-pane-container surface-card overflow-hidden rounded-xl"
          data-testid="demo-sensor-pane"
        >
          <EdgeSensorView embedded initialBusId="R2-04" />
        </div>

        <div
          className="split-pane-container surface-card overflow-hidden rounded-xl"
          data-testid="demo-commuter-pane"
        >
          <CommuterView embedded />
        </div>
      </div>
    </section>
  );
}
