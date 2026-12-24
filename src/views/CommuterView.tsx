import { AtThisStopPanel } from '../components/AtThisStopPanel';
import { CommuterSheet } from '../components/CommuterSheet';
import { GeminiVoiceDock } from '../components/GeminiVoiceDock';
import { KarachiMap } from '../components/KarachiMap';
import { PlanTripPanel } from '../components/PlanTripPanel';
import { useApp } from '../state/AppProvider';

export interface CommuterViewProps {
  embedded?: boolean;
}

export function CommuterView({ embedded = false }: CommuterViewProps) {
  const {
    buses,
    theme,
    languageMode,
    commuterTab,
    setCommuterTab,
    selectedStopId,
    setSelectedStopId,
    setSelectedBusId,
    setOriginId,
    setDestinationId,
    highlightedCorridors,
    highlightedStops,
    setHighlightedCorridors,
    setHighlightedStops,
  } = useApp();

  const applyNayaToZaitoon = () => {
    setCommuterTab('plan');
    setOriginId('naya-nazimabad');
    setDestinationId('zaitoon-ashraf-it-park');
  };

  const applyUniToClifton = () => {
    setCommuterTab('plan');
    setOriginId('karachi-university');
    setDestinationId('dolmen-mall-clifton');
  };

  const applyBalochColonyScenario = () => {
    setCommuterTab('stop');
    setSelectedStopId('baloch-colony');
    setHighlightedCorridors([]);
    setHighlightedStops(['baloch-colony']);
  };

  const HeadingTag = embedded ? 'h2' : 'h1';

  return (
    <div
      className={
        embedded
          ? 'flex w-full flex-col gap-3 p-3 sm:p-4'
          : 'relative flex flex-1 flex-col overflow-hidden sm:flex-row'
      }
      style={embedded ? undefined : { minBlockSize: 'calc(100dvh - 4rem)' }}
    >
      <HeadingTag className="sr-only">BusBuddy Karachi Commuter App</HeadingTag>

      <div
        className={
          embedded
            ? 'surface-card relative h-[240px] w-full overflow-hidden rounded-xl'
            : 'relative h-[45dvh] min-h-[260px] w-full flex-1 sm:h-auto'
        }
      >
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

      <CommuterSheet embedded={embedded}>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick scenarios">
          <button
            type="button"
            onClick={applyNayaToZaitoon}
            className="touch-target surface-interactive rounded-full px-3 py-1 text-xs font-semibold"
          >
            Naya Nazimabad → Zaitoon Ashraf IT Park
          </button>
          <button
            type="button"
            onClick={applyUniToClifton}
            className="touch-target surface-interactive rounded-full px-3 py-1 text-xs font-semibold"
          >
            University Rd → Clifton
          </button>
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

        {commuterTab === 'stop' ? <AtThisStopPanel /> : <PlanTripPanel />}
        <GeminiVoiceDock />
      </CommuterSheet>
    </div>
  );
}
