import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import { ApplicationShell } from './components/shell/ApplicationShell.js';
import { Dashboard } from './pages/Dashboard.js';
import { useSettingsQuery } from './lib/queries.js';

const ModulePage = lazy(() =>
  import('./pages/ModulePage.js').then((module) => ({ default: module.ModulePage })),
);
const Settings = lazy(() =>
  import('./pages/Settings.js').then((module) => ({ default: module.Settings })),
);
const AgentLibrary = lazy(() =>
  import('./features/agents/AgentLibrary.js').then((module) => ({ default: module.AgentLibrary })),
);
const AgentBuilder = lazy(() =>
  import('./features/agents/AgentBuilder.js').then((module) => ({ default: module.AgentBuilder })),
);
const SwarmLibrary = lazy(() =>
  import('./features/swarms/SwarmLibrary.js').then((module) => ({ default: module.SwarmLibrary })),
);
const Studio = lazy(() =>
  import('./features/studio/Studio.js').then((module) => ({ default: module.Studio })),
);
const RunWorkspace = lazy(() =>
  import('./features/runs/RunWorkspace.js').then((module) => ({ default: module.RunWorkspace })),
);

export function App() {
  const settings = useSettingsQuery();
  useEffect(() => {
    document.documentElement.dataset.theme = settings.data?.value.theme ?? 'dark';
  }, [settings.data?.value.theme]);
  return (
    <ApplicationShell>
      <Suspense
        fallback={
          <div className="page loading-copy" role="status">
            Loading workspace…
          </div>
        }
      >
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/agents" element={<AgentLibrary />} />
          <Route path="/agents/new" element={<AgentBuilder />} />
          <Route path="/agents/:id" element={<AgentBuilder />} />
          <Route path="/agents/:id/versions/:versionId" element={<AgentBuilder />} />
          <Route path="/swarms" element={<SwarmLibrary />} />
          <Route path="/studio" element={<Studio />} />
          <Route path="/studio/:id" element={<Studio />} />
          <Route path="/studio/:id/versions/:versionId" element={<Studio />} />
          <Route path="/mission-control" element={<RunWorkspace />} />
          {['/tools', '/knowledge'].map((path) => (
            <Route key={path} path={path} element={<ModulePage path={path} />} />
          ))}
          <Route path="*" element={<ModulePage path="not-found" />} />
        </Routes>
      </Suspense>
    </ApplicationShell>
  );
}
