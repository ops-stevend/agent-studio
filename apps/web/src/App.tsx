import { useEffect, useState } from 'react';

interface HealthResponse {
  status: 'ok';
  service: 'swarm-studio';
  timestamp: string;
}

type HealthState =
  { kind: 'loading' } | { kind: 'healthy'; health: HealthResponse } | { kind: 'error' };

function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null) return false;

  return (
    'status' in value &&
    value.status === 'ok' &&
    'service' in value &&
    value.service === 'swarm-studio' &&
    'timestamp' in value &&
    typeof value.timestamp === 'string' &&
    Number.isFinite(Date.parse(value.timestamp))
  );
}

export function App() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<HealthState>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 5_000);

    async function checkHealth() {
      try {
        const response = await fetch('/api/health', {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('Health request failed.');

        const health: unknown = await response.json();
        if (!isHealthResponse(health)) throw new Error('Unexpected health response.');
        if (active) setState({ kind: 'healthy', health });
      } catch {
        if (active) setState({ kind: 'error' });
      } finally {
        window.clearTimeout(timeout);
      }
    }

    void checkHealth();

    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  function refresh() {
    setState({ kind: 'loading' });
    setAttempt((current) => current + 1);
  }

  const heading =
    state.kind === 'healthy'
      ? 'Local API is online'
      : state.kind === 'error'
        ? 'Unable to reach the local API'
        : 'Connecting to your local API';

  return (
    <div className="app">
      <header className="site-header">
        <a className="brand" href="/" aria-label="Swarm Studio home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none">
              <path d="m16 4 10.4 6v12L16 28 5.6 22V10L16 4Z" />
              <path d="m16 10 5.2 3v6L16 22l-5.2-3v-6l5.2-3Z" />
              <path d="M16 4v6m10.4 0-5.2 3m5.2 9-5.2-3M16 28v-6M5.6 22l5.2-3m-5.2-9 5.2 3" />
            </svg>
          </span>
          Swarm <span className="brand-secondary">Studio</span>
        </a>
        <span className="local-label">
          <span aria-hidden="true" className="local-dot" />
          Local development
        </span>
      </header>

      <main>
        <div className="intro">
          <p className="eyebrow">SWARM STUDIO / FOUNDATION</p>
          <h1>A foundation for your agents.</h1>
          <p className="intro-copy">
            Your local workspace starts here. Check the connection between the studio and its API.
          </p>
        </div>

        <section className={`health-card ${state.kind}`} aria-labelledby="health-title">
          <div className="card-topline">
            <span className="section-label">SYSTEM CONNECTION</span>
            <span className="endpoint">GET /api/health</span>
          </div>
          <div className="health-content" role="status" aria-live="polite" aria-atomic="true">
            <span className="health-icon" aria-hidden="true">
              {state.kind === 'healthy' ? '✓' : state.kind === 'error' ? '!' : '·'}
            </span>
            <div>
              <h2 id="health-title">{heading}</h2>
              <p>
                {state.kind === 'healthy'
                  ? 'The backend responded successfully to this health check.'
                  : state.kind === 'error'
                    ? 'Check that the server is running, then try the connection again.'
                    : 'Waiting for a response from the backend…'}
              </p>
            </div>
          </div>

          {state.kind === 'healthy' && (
            <dl className="connection-details">
              <div>
                <dt>Service</dt>
                <dd>{state.health.service}</dd>
              </div>
              <div>
                <dt>API status</dt>
                <dd className="status-value">
                  <span aria-hidden="true" />
                  {state.health.status}
                </dd>
              </div>
              <div>
                <dt>Checked at</dt>
                <dd>
                  <time dateTime={state.health.timestamp}>
                    {new Date(state.health.timestamp).toLocaleTimeString()}
                  </time>
                </dd>
              </div>
            </dl>
          )}

          <div className="card-footer">
            <p>This check confirms API availability.</p>
            <button type="button" onClick={refresh} disabled={state.kind === 'loading'}>
              <span aria-hidden="true">↻</span>
              {state.kind === 'loading'
                ? 'Checking…'
                : state.kind === 'error'
                  ? 'Retry connection'
                  : 'Check again'}
            </button>
          </div>
        </section>

        <aside className="milestone-note" aria-label="Current implementation scope">
          <span className="milestone-number">001</span>
          <div>
            <h2>Repository &amp; development foundation</h2>
            <p>
              This is the first implementation milestone. Agent creation, swarm editing, and
              execution will arrive in later milestones.
            </p>
          </div>
        </aside>
      </main>

      <footer className="site-footer">
        <span>Swarm Studio</span>
        <span>Local-first. Built for your workflow.</span>
      </footer>
    </div>
  );
}
