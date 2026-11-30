import { useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import { ApplicationShell } from './components/shell/ApplicationShell.js';
import { Dashboard } from './pages/Dashboard.js';
import { ModulePage } from './pages/ModulePage.js';
import { Settings } from './pages/Settings.js';
import { useSettingsQuery } from './lib/queries.js';

export function App() {
  const settings = useSettingsQuery();
  useEffect(() => {
    document.documentElement.dataset.theme = settings.data?.value.theme ?? 'dark';
  }, [settings.data?.value.theme]);
  return (
    <ApplicationShell>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/settings" element={<Settings />} />
        {[
          '/agents',
          '/agents/new',
          '/swarms',
          '/studio',
          '/tools',
          '/mission-control',
          '/knowledge',
        ].map((path) => (
          <Route key={path} path={path} element={<ModulePage path={path} />} />
        ))}
        <Route path="*" element={<ModulePage path="not-found" />} />
      </Routes>
    </ApplicationShell>
  );
}
