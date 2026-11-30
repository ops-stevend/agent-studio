import {
  Activity,
  ArrowRight,
  Bot,
  Boxes,
  Clock3,
  Database,
  FolderOpen,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useDashboardQuery, useHealthQuery } from '../lib/queries.js';

export function Dashboard() {
  const dashboard = useDashboardQuery();
  const health = useHealthQuery();
  const counts = dashboard.data?.counts;
  const stats = [
    {
      label: 'Agents',
      value: counts?.agents,
      icon: Bot,
      path: '/agents',
      note: 'Reusable definitions',
    },
    {
      label: 'Swarms',
      value: counts?.swarms,
      icon: Boxes,
      path: '/swarms',
      note: 'Collaborative teams',
    },
    {
      label: 'Total runs',
      value: counts?.runs,
      icon: Activity,
      path: '/mission-control',
      note: `${counts?.activeRuns ?? '—'} active runs`,
    },
    {
      label: 'Approvals',
      value: counts?.pendingApprovals,
      icon: ShieldCheck,
      path: '/mission-control',
      note: 'Awaiting a decision',
    },
  ];
  return (
    <div className="page dashboard-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Your workspace, connected.</p>
          <h1>
            Workspace overview<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">Build with purpose. Bring your agents together.</p>
        </div>
        <span className="badge">
          <span className="status-dot" />
          Local workspace
        </span>
      </div>
      {dashboard.isError && (
        <div role="alert" className="error-banner">
          <span>Workspace data could not be loaded. {dashboard.error.message}</span>
          <button className="button secondary" onClick={() => void dashboard.refetch()}>
            Retry dashboard
          </button>
        </div>
      )}
      <section className="stats-grid" aria-label="Persisted workspace counts">
        {stats.map(({ label, value, icon: Icon, path, note }) => (
          <Link className="stat-card panel" key={label} to={path}>
            <div className="stat-top">
              <span>{label}</span>
              <Icon size={17} />
            </div>
            <strong>{dashboard.isError ? '—' : (value ?? '…')}</strong>
            <div className="stat-bottom">
              <span>{note}</span>
              <ArrowRight size={13} />
            </div>
          </Link>
        ))}
      </section>
      <section className="welcome-card">
        <div className="welcome-copy">
          <span className="badge violet-badge">A local-first foundation</span>
          <h2>
            A workspace for
            <br />
            your next big idea.
          </h2>
          <p>
            Define agents. Compose teams. Stay in control.
            <br />
            Your work starts here, on your machine.
          </p>
          <Link className="button primary" to="/agents">
            Explore agent library
            <ArrowRight size={14} />
          </Link>
        </div>
        <div className="constellation" aria-hidden="true">
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="orbit-line horizontal" />
          <div className="orbit-line vertical" />
          <div className="node node-center">
            <Boxes size={30} strokeWidth={1.3} />
          </div>
          <div className="node node-one">
            <Bot size={21} />
          </div>
          <div className="node node-two">
            <Database size={19} />
          </div>
          <div className="node node-three">
            <Bot size={21} />
          </div>
          <div className="node node-four">
            <ShieldCheck size={19} />
          </div>
          <span className="orbit-caption">Designed to work together</span>
        </div>
      </section>
      <div className="dashboard-lower">
        <section className="panel recent-panel">
          <div className="section-heading">
            <h2>
              <Clock3 size={16} />
              Recent runs
            </h2>
            <Link to="/mission-control">
              Mission Control
              <ArrowRight size={13} />
            </Link>
          </div>
          {dashboard.isPending ? (
            <p className="loading-copy" role="status">
              Loading persisted runs…
            </p>
          ) : dashboard.isError ? (
            <p className="loading-copy">
              Run history is unavailable while the API is disconnected.
            </p>
          ) : dashboard.data?.recentRuns.length ? (
            <div className="run-list">
              {dashboard.data.recentRuns.map((run) => (
                <div className="run-row" key={run.id}>
                  <span className="run-icon">
                    <Activity size={16} />
                  </span>
                  <div>
                    <strong>{run.swarmName}</strong>
                    <time dateTime={run.createdAt}>{new Date(run.createdAt).toLocaleString()}</time>
                  </div>
                  <span className="badge muted-badge">{run.state}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="runs-empty">
              <span className="empty-icon">
                <Activity size={23} strokeWidth={1.4} />
              </span>
              <h3>No runs yet</h3>
              <p>
                Runs will appear here when execution is available.
                <br />
                Your workspace is ready for what comes next.
              </p>
              <Link to="/swarms">
                Discover your swarm library
                <ArrowRight size={13} />
              </Link>
            </div>
          )}
        </section>
        <section className="panel system-panel" aria-label="System connection">
          <div className="section-heading">
            <h2>
              <Activity size={16} />
              System connection
            </h2>
            <span
              className={`status-dot ${health.isError ? 'offline' : health.isPending ? 'pending' : ''}`}
            />
          </div>
          <div className="system-content" role="status">
            <h3>
              {health.isError
                ? 'Unable to reach the local API'
                : health.isPending
                  ? 'Connecting to your local API'
                  : 'Local API is online'}
            </h3>
            <p>
              {health.isError
                ? 'Check that the server is running, then try again.'
                : 'Your studio connects directly to its local API.'}
            </p>
          </div>
          <dl className="system-details">
            <div>
              <dt>Service</dt>
              <dd>{health.data?.service ?? '—'}</dd>
            </div>
            <div>
              <dt>API status</dt>
              <dd>{health.isError ? 'Unavailable' : (health.data?.status ?? 'Checking')}</dd>
            </div>
            <div>
              <dt>Checked at</dt>
              <dd>
                {health.data ? (
                  <time dateTime={health.data.timestamp}>
                    {new Date(health.data.timestamp).toLocaleTimeString()}
                  </time>
                ) : (
                  '—'
                )}
              </dd>
            </div>
          </dl>
          <button
            className="connection-check"
            disabled={health.isPending}
            onClick={() => void health.refetch()}
          >
            {health.isPending ? 'Checking…' : health.isError ? 'Retry connection' : 'Check again'}
            <ArrowRight size={13} />
          </button>
        </section>
      </div>
      <div className="workspace-summary">
        <span>
          <FolderOpen size={13} />
          {counts?.workspaces ?? '—'} workspaces
        </span>
        <span>
          <Database size={13} />
          {counts?.artifacts ?? '—'} artifacts
        </span>
        <span className="summary-note">Persisted locally. Yours by design.</span>
      </div>
    </div>
  );
}
