import React from 'react';
import { AppProvider, useApp } from './ui/state/AppContext';
import { AppShell } from './ui/layout/AppShell';
import { HomeView } from './ui/home/HomeView';
import { SessionPlayer } from './ui/session/SessionPlayer';
import { ProgressView } from './ui/progress/ProgressView';
import { ExplorerView } from './ui/explorer/ExplorerView';
import { LanguageAteliersView } from './ui/explorer/LanguageAteliersView';
import { ControleBlancView } from './ui/explorer/ControleBlancView';
import { ParentView } from './ui/parent/ParentView';
import { SettingsView } from './ui/settings/SettingsView';

const ActiveRouteView: React.FC = () => {
  const { route } = useApp();

  switch (route) {
    case '#/session':
      return <SessionPlayer />;
    case '#/explorer':
      return <ExplorerView />;
    case '#/langues':
      return <LanguageAteliersView />;
    case '#/controle-blanc':
      return <ControleBlancView />;
    case '#/progress':
      return <ProgressView />;
    case '#/parent':
      return <ParentView />;
    case '#/settings':
      return <SettingsView />;
    case '#/':
    default:
      return <HomeView />;
  }
};

export function App(): React.ReactElement {
  return (
    <AppProvider>
      <AppShell>
        <ActiveRouteView />
      </AppShell>
    </AppProvider>
  );
}

export default App;
