import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowRight,
  Bot,
  Copy,
  Download,
  Plus,
  Search,
  Upload,
  History,
} from 'lucide-react';
import { Button, Input, Field, EmptyState, ConfirmDialog } from '../../components/ui/index.js';
import { swarmApi, exportUrl, useSwarms, useSwarmVersions } from './api.js';
import '../agents/agents.css';

export function SwarmLibrary() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [state, setState] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [cursor, setCursor] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ id: string; name: string }>();
  const [historyCursor, setHistoryCursor] = useState('');
  const versions = useSwarmVersions(history?.id, historyCursor);
  const [archive, setArchive] = useState<{ id: string; name: string; revision: number }>();
  const filters = new URLSearchParams({
    ...(search ? { search } : {}),
    ...(state ? { state } : {}),
    includeArchived: String(includeArchived),
    limit: '24',
    ...(cursor ? { cursor } : {}),
  });
  const query = useSwarms(filters);
  function filter(update: () => void) {
    update();
    setCursor('');
  }
  async function perform(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      await client.invalidateQueries({ queryKey: ['swarms'] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The action failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="page agent-library">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Your reusable building blocks</p>
          <h1>
            Swarm library<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">Compose published agents into reusable visual teams.</p>
        </div>
        <div className="agent-actions">
          <Button variant="secondary" disabled={busy} onClick={() => file.current?.click()}>
            <Upload size={15} />
            Import JSON
          </Button>
          <Link className="ui-button ui-button-primary" to="/studio">
            <Plus size={16} />
            Create swarm
          </Link>
        </div>
      </div>
      <input
        ref={file}
        className="agent-file-input"
        type="file"
        accept="application/json,.json"
        aria-label="Import swarm JSON"
        onChange={(event) => {
          const selected = event.target.files?.[0];
          if (selected)
            void perform(async () => {
              if (selected.size > 4 * 1024 * 1024)
                throw new Error('Import must be no larger than 4 MiB.');
              const imported = await swarmApi.import(await selected.text());
              navigate(`/studio/${imported.value.id}`);
            });
          event.target.value = '';
        }}
      />
      <section className="panel agent-filters" aria-label="Filter swarms">
        <div className="agent-search">
          <Search size={16} />
          <Input
            aria-label="Search swarms"
            placeholder="Search your swarms…"
            value={search}
            onChange={(e) => filter(() => setSearch(e.target.value))}
          />
        </div>
        <Field id="agent-state" label="State">
          <select
            className="ui-input"
            value={state}
            onChange={(e) => filter(() => setState(e.target.value))}
          >
            <option value="">All states</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
          </select>
        </Field>
        <label className="agent-check">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => filter(() => setIncludeArchived(e.target.checked))}
          />
          Include archived
        </label>
      </section>
      {history && (
        <section
          className="panel"
          aria-label="Swarm version history"
          style={{ padding: 20, marginTop: 20 }}
        >
          <h2>Published history: {history.name}</h2>
          <p>Exact immutable versions, paginated by version ID.</p>
          {versions.isPending ? (
            <p role="status">Loading versions…</p>
          ) : versions.isError ? (
            <p role="alert">{versions.error.message}</p>
          ) : (
            <>
              {versions.data.items.length === 0 && <p>No published versions yet.</p>}
              <ul>
                {versions.data.items.map((version) => (
                  <li key={version.versionId}>
                    <Link to={`/studio/${version.id}/versions/${version.versionId}`}>
                      {version.name} · {version.publishedAt} · {version.versionId}
                    </Link>
                  </li>
                ))}
              </ul>
              {historyCursor && (
                <Button variant="secondary" onClick={() => setHistoryCursor('')}>
                  First history page
                </Button>
              )}
              {versions.data.nextCursor && (
                <Button
                  variant="secondary"
                  onClick={() => setHistoryCursor(versions.data.nextCursor!)}
                >
                  Next history page
                </Button>
              )}
            </>
          )}
          <Button variant="ghost" onClick={() => setHistory(undefined)}>
            Close history
          </Button>
        </section>
      )}
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {query.isPending ? (
        <p role="status" className="loading-copy">
          Loading swarm library…
        </p>
      ) : query.isError ? (
        <div className="error-banner" role="alert">
          {query.error.message}
          <Button variant="secondary" onClick={() => void query.refetch()}>
            Retry library
          </Button>
        </div>
      ) : query.data.items.length === 0 ? (
        <EmptyState
          title="Space for your next idea"
          description="Create a swarm and add published agents to its visual canvas."
          action={
            <Link className="ui-button ui-button-primary" to="/studio">
              Create your first swarm
            </Link>
          }
        />
      ) : (
        <>
          <div className="agent-result-count">{query.data.items.length} swarms on this page</div>
          <div className="agent-grid">
            {query.data.items.map(({ value, revision, archivedAt }) => (
              <article className="panel agent-card" key={value.id}>
                <div className="agent-card-top">
                  <span className="agent-avatar">
                    <Bot size={23} />
                  </span>
                  <span className="badge">
                    {archivedAt ? 'Archived' : value.state === 'draft' ? 'Draft' : 'Published'}
                  </span>
                </div>
                <Link to={`/studio/${value.id}`} className="agent-card-title">
                  <h2>{value.name}</h2>
                  <ArrowRight size={16} />
                </Link>
                <p className="agent-card-description">
                  {value.description || 'No description added.'}
                </p>
                <div className="agent-card-meta">
                  <span>
                    {value.agentNodes.length} agents · {value.controlNodes.length} controls
                  </span>
                  <span>{value.dataConnections.length} data connections</span>
                </div>
                <div className="agent-card-footer">
                  <Link to={`/studio/${value.id}`} className="agent-text-link">
                    {value.state === 'draft' ? 'Edit draft' : 'View details'}
                  </Link>
                  <div className="agent-actions">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`History ${value.name}`}
                      onClick={() => {
                        setHistory({ id: value.id, name: value.name });
                        setHistoryCursor('');
                      }}
                    >
                      <History size={15} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Duplicate ${value.name}`}
                      disabled={busy || Boolean(archivedAt)}
                      onClick={() =>
                        void perform(async () => {
                          const copy = await swarmApi.action(value.id, 'duplicate', {
                            expectedRevision: revision,
                          });
                          navigate(`/studio/${copy.value.id}`);
                        })
                      }
                    >
                      <Copy size={15} />
                    </Button>
                    <a
                      className="ui-button ui-button-ghost ui-button-icon"
                      href={exportUrl(value.id)}
                      aria-label={`Export ${value.name}`}
                      download
                    >
                      <Download size={15} />
                    </a>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Archive ${value.name}`}
                      disabled={Boolean(archivedAt)}
                      onClick={() => setArchive({ id: value.id, name: value.name, revision })}
                    >
                      <Archive size={15} />
                    </Button>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <div className="agent-pagination">
            {cursor && (
              <Button variant="secondary" onClick={() => setCursor('')}>
                First page
              </Button>
            )}
            {query.data.nextCursor && (
              <Button variant="secondary" onClick={() => setCursor(query.data.nextCursor!)}>
                Next page
              </Button>
            )}
          </div>
        </>
      )}
      <ConfirmDialog
        open={Boolean(archive)}
        onOpenChange={(open) => {
          if (!open) setArchive(undefined);
        }}
        title={`Archive ${archive?.name ?? 'swarm'}?`}
        description="This removes the swarm from the active library. Published versions and existing history are preserved."
        confirmLabel="Archive swarm"
        destructive
        onConfirm={async () => {
          if (!archive) return;
          await swarmApi.action(archive.id, 'archive', { expectedRevision: archive.revision });
          await client.invalidateQueries({ queryKey: ['swarms'] });
        }}
      />
    </div>
  );
}
