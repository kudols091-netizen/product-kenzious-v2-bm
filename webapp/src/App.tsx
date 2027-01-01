import React from 'react';
import { ShellLayout } from './components/ShellLayout';
import { ContentStudioPage } from './pages/ContentStudioPage';
import { GridModulePage } from './pages/GridModulePage';
import { HomeOverviewPage } from './pages/HomeOverviewPage';
import { RunnerHubPage } from './pages/RunnerHubPage';
import { StandaloneAppPage } from './pages/StandaloneAppPage';
import { useAppStore } from './store/useAppStore';
import type { GridModuleKey } from './types';

const GRID_MODULES = new Set<GridModuleKey>(['clone', 'ads', 'camp', 'pixel', 'bm', 'page', 'group']);

export const App: React.FC = () => {
  const route = useAppStore((s) => s.route);

  const renderPage = () => {
    if (route === 'home') return <HomeOverviewPage />;
    if (route === 'content') return <ContentStudioPage />;
    if (route === 'runner-hub') return <RunnerHubPage />;
    if (route.startsWith('app:')) {
      return <StandaloneAppPage slug={route.slice(4)} />;
    }
    if (GRID_MODULES.has(route as GridModuleKey)) {
      return <GridModulePage module={route as GridModuleKey} />;
    }
    return <HomeOverviewPage />;
  };

  return <ShellLayout>{renderPage()}</ShellLayout>;
};

export default App;
