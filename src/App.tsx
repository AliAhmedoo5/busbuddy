import { useApp } from './state/AppProvider';
import { QrPairingModal } from './components/QrPairingModal';
import { TopNavBar } from './components/TopNavBar';
import { CommuterView } from './views/CommuterView';
import { ControlRoomView } from './views/ControlRoomView';
import { EdgeSensorView } from './views/EdgeSensorView';
import { JudgeSplitView } from './views/JudgeSplitView';

export function AppShell() {
  const { currentPath } = useApp();

  return (
    <div className="app-shell">
      <TopNavBar />
      <main className="flex flex-1 flex-col">
        {currentPath === '/' && <CommuterView />}
        {currentPath === '/sensor' && <EdgeSensorView />}
        {currentPath === '/control' && <ControlRoomView />}
        {currentPath === '/demo' && <JudgeSplitView />}
      </main>
      <QrPairingModal />
    </div>
  );
}

export default AppShell;
