import { useState } from 'react';
import { Monitor, Moon, Save, Sun } from 'lucide-react';
import { useSettingsQuery, useUpdateSettingsMutation } from '../lib/queries.js';
import { useToast } from '../components/ui/index.js';

export function Settings() {
  const query = useSettingsQuery();
  const mutation = useUpdateSettingsMutation();
  const { toast } = useToast();
  const [error, setError] = useState<string | null>(null);
  async function changeSetting(update: { theme?: 'dark' | 'light'; snapToGrid?: boolean }) {
    if (!query.data) return;
    setError(null);
    try {
      await mutation.mutateAsync({
        value: { ...query.data.value, ...update },
        expectedRevision: query.data.revision,
      });
      toast({
        title: 'Settings saved',
        description: 'Your preference is stored in the local database.',
        variant: 'success',
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Settings could not be saved.');
    }
  }
  return (
    <div className="page settings-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Make it your own</p>
          <h1>
            Workspace settings<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">Preferences for your local development environment.</p>
        </div>
        <span className="badge">
          <Save size={12} />
          Local preferences
        </span>
      </div>
      {query.isPending ? (
        <div className="panel loading-copy" role="status">
          Loading workspace settings…
        </div>
      ) : query.isError ? (
        <div className="error-banner" role="alert">
          {query.error.message}
          <button className="button secondary" onClick={() => void query.refetch()}>
            Retry settings
          </button>
        </div>
      ) : (
        query.data && (
          <>
            {error && (
              <div className="error-banner" role="alert">
                <span>
                  {error} Refresh settings before trying again if another tab changed them.
                </span>
                <button className="button secondary" onClick={() => void query.refetch()}>
                  Refresh settings
                </button>
              </div>
            )}
            <section className="panel settings-section">
              <div className="settings-section-heading">
                <Monitor size={18} />
                <div>
                  <h2>Appearance</h2>
                  <p>A comfortable space for focused work.</p>
                </div>
              </div>
              <div className="setting-row">
                <div>
                  <h3>Color theme</h3>
                  <p>Choose how Swarm Studio looks on this device.</p>
                </div>
                <div className="theme-options" role="group" aria-label="Color theme">
                  <button
                    aria-pressed={query.data.value.theme === 'dark'}
                    disabled={mutation.isPending}
                    onClick={() => void changeSetting({ theme: 'dark' })}
                  >
                    <Moon size={15} />
                    Dark
                  </button>
                  <button
                    aria-pressed={query.data.value.theme === 'light'}
                    disabled={mutation.isPending}
                    onClick={() => void changeSetting({ theme: 'light' })}
                  >
                    <Sun size={15} />
                    Light
                  </button>
                </div>
              </div>
            </section>
            <section className="panel settings-section">
              <div className="settings-section-heading">
                <h2>Editor preferences</h2>
                <span className="badge muted-badge">Used when editors are available</span>
              </div>
              <div className="setting-row">
                <div>
                  <h3>Snap to grid</h3>
                  <p>Store your preference for the future visual canvas.</p>
                </div>
                <label className="switch-label">
                  <input
                    type="checkbox"
                    aria-label="Snap to grid"
                    checked={query.data.value.snapToGrid}
                    disabled={mutation.isPending}
                    onChange={(event) => void changeSetting({ snapToGrid: event.target.checked })}
                  />
                  <span aria-hidden="true" className="switch-track" />
                </label>
              </div>
            </section>
            <section className="panel settings-section">
              <div className="settings-section-heading">
                <h2>Execution configuration</h2>
                <span className="badge muted-badge">Simulated demo runtime</span>
              </div>
              <div className="setting-row">
                <div>
                  <h3>Global concurrency</h3>
                  <p>
                    The worker uses SWARM_EXECUTION_CONCURRENCY from the server environment. This
                    stored preference is reserved for a future settings control.
                  </p>
                </div>
                <span className="setting-value">
                  Stored preference: {query.data.value.globalConcurrency}
                </span>
              </div>
              <div className="setting-row">
                <div>
                  <h3>Default workspace</h3>
                  <p>Workspace management is not implemented yet.</p>
                </div>
                <span className="setting-value">
                  {query.data.value.defaultWorkspaceId ?? 'Not assigned'}
                </span>
              </div>
            </section>
            <p className="settings-note">
              Settings revision {query.data.revision} · Changes save automatically to your local
              database.
            </p>
          </>
        )
      )}
    </div>
  );
}
