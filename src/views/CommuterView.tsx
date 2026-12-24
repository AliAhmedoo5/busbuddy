import { AtThisStopPanel } from '../components/AtThisStopPanel';
import { KarachiMap } from '../components/KarachiMap';
import { useApp } from '../state/AppProvider';

export function CommuterView() {
  const {
    buses,
    theme,
    languageMode,
    commuterTab,
    setCommuterTab,
    selectedStopId,
    setSelectedStopId,
    setSelectedBusId,
    highlightedCorridors,
    highlightedStops,
    setHighlightedCorridors,
    setHighlightedStops,
  } = useApp();

  const applyBalochColonyScenario = () => {
    setCommuterTab('stop');
    setSelectedStopId('baloch-colony');
    setHighlightedCorridors([]);
    setHighlightedStops(['baloch-colony']);
  };

  return (
    <div
      className="relative flex flex-1 flex-col overflow-hidden sm:flex-row"
      style={{ minBlockSize: 'calc(100dvh - 4rem)' }}
    >
      <h1 className="sr-only">BusBuddy Karachi Commuter App</h1>

      <div className="relative h-[45dvh] min-h-[260px] w-full flex-1 sm:h-auto">
        <KarachiMap
          buses={buses}
          theme={theme}
          languageMode={languageMode}
          selectedStopId={selectedStopId}
          highlightedCorridors={highlightedCorridors}
          highlightedStops={highlightedStops}
          onSelectStop={(id) => {
            setSelectedStopId(id);
            setCommuterTab('stop');
          }}
          onSelectBus={setSelectedBusId}
        />
      </div>

      <aside
        className="surface-card flex w-full flex-col gap-3 overflow-y-auto p-3 sm:w-[410px] sm:max-w-[44vw] sm:border-s sm:p-4"
        style={{ maxBlockSize: 'calc(100dvh - 4rem)' }}
        aria-label="Commuter transit panel"
      >
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick scenarios">
          <button
            type="button"
            onClick={applyBalochColonyScenario}
            className="touch-target surface-interactive rounded-full px-3 py-1 text-xs font-semibold"
          >
            At Baloch Colony Stop
          </button>
        </div>

        <div
          className="surface-interactive grid grid-cols-2 gap-1 rounded-lg p-1"
          role="tablist"
          aria-label="Commuter view mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={commuterTab === 'stop'}
            onClick={() => setCommuterTab('stop')}
            className="touch-target rounded-md px-3 py-1.5 text-xs font-semibold sm:text-sm"
            style={{
              backgroundColor:
                commuterTab === 'stop' ? 'var(--fleet-green-line-badge)' : 'transparent',
              color: commuterTab === 'stop' ? '#FFFFFF' : 'var(--text-primary)',
            }}
          >
            At This Stop
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={commuterTab === 'plan'}
            onClick={() => setCommuterTab('plan')}
            className="touch-target rounded-md px-3 py-1.5 text-xs font-semibold sm:text-sm"
            style={{
              backgroundColor:
                commuterTab === 'plan' ? 'var(--fleet-green-line-badge)' : 'transparent',
              color: commuterTab === 'plan' ? '#FFFFFF' : 'var(--text-primary)',
            }}
          >
            Plan Trip
          </button>
        </div>

        {commuterTab === 'stop' ? <AtThisStopPanel /> : null}
      </aside>
    </div>
  );
}
