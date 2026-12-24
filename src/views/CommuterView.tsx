import { KarachiMap } from '../components/KarachiMap';
import { useApp } from '../state/AppProvider';

export function CommuterView() {
  const {
    buses,
    theme,
    languageMode,
    selectedStopId,
    setSelectedStopId,
    setSelectedBusId,
    highlightedCorridors,
    highlightedStops,
  } = useApp();

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden" style={{ minBlockSize: 'calc(100dvh - 4rem)' }}>
      <h1 className="sr-only">BusBuddy Karachi Commuter App</h1>
      <div className="h-full w-full flex-1">
        <KarachiMap
          buses={buses}
          theme={theme}
          languageMode={languageMode}
          selectedStopId={selectedStopId}
          highlightedCorridors={highlightedCorridors}
          highlightedStops={highlightedStops}
          onSelectStop={setSelectedStopId}
          onSelectBus={setSelectedBusId}
        />
      </div>
    </div>
  );
}
