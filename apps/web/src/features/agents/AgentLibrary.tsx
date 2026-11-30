import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowRight, Bot, Copy, Download, Plus, Search, Upload } from 'lucide-react';
import { Button, Input, Field, EmptyState, ConfirmDialog } from '../../components/ui/index.js';
import { agentApi, exportUrl, useAgents, useCatalog } from './api.js';
import './agents.css';

export function AgentLibrary() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState('');
  const [state, setState] = useState('');
  const [runtimeId, setRuntimeId] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [cursor, setCursor] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [archive, setArchive] = useState<{ id: string; name: string; revision: number }>();
  const catalog = useCatalog();
  const filters = new URLSearchParams({
    ...(search ? { search } : {}),
    ...(tag ? { tag } : {}),
    ...(state ? { state } : {}),
    ...(runtimeId ? { runtimeId } : {}),
    includeArchived: String(includeArchived),
    limit: '24',
    ...(cursor ? { cursor } : {}),
  });
  const query = useAgents(filters);
  function filter(update: () => void) {
    update();
    setCursor('');
  }
  async function perform(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      await client.invalidateQueries({ queryKey: ['agents'] });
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
            Agent library<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">
            Shape the expertise. Define the interface. Build something entirely your own.
          </p>
        </div>
        <div className="agent-actions">
          <Button variant="secondary" disabled={busy} onClick={() => file.current?.click()}>
            <Upload size={15} />
            Import JSON
          </Button>
          <Link className="ui-button ui-button-primary" to="/agents/new">
            <Plus size={16} />
            Create agent
          </Link>
        </div>
      </div>
      <input
        ref={file}
        className="agent-file-input"
        type="file"
        accept="application/json,.json"
        aria-label="Import agent JSON"
        onChange={(event) => {
          const selected = event.target.files?.[0];
          if (selected)
            void perform(async () => {
              if (selected.size > 4 * 1024 * 1024)
                throw new Error('Import must be no larger than 4 MiB.');
              const imported = await agentApi.import(await selected.text());
              navigate(`/agents/${imported.value.id}`);
            });
          event.target.value = '';
        }}
      />
      <section className="panel agent-filters" aria-label="Filter agents">
        <div className="agent-search">
          <Search size={16} />
          <Input
            aria-label="Search agents"
            placeholder="Search your agents…"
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
        <Field id="agent-runtime" label="Runtime">
          <select
            className="ui-input"
            value={runtimeId}
            onChange={(e) => filter(() => setRuntimeId(e.target.value))}
          >
            <option value="">All runtimes</option>
            {catalog.data?.runtimes.map((runtime) => (
              <option key={runtime.id} value={runtime.id}>
                {runtime.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id="agent-tag-filter" label="Tag">
          <Input
            placeholder="Any tag"
            value={tag}
            onChange={(e) => filter(() => setTag(e.target.value))}
          />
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
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {query.isPending ? (
        <p role="status" className="loading-copy">
          Loading agent library…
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
          description="Create a custom agent with your instructions, runtime configuration and typed inputs and outputs."
          action={
            <Link className="ui-button ui-button-primary" to="/agents/new">
              Create your first agent
            </Link>
          }
        />
      ) : (
        <>
          <div className="agent-result-count">{query.data.items.length} agents on this page</div>
          <div className="agent-grid">
            {query.data.items.map(({ value, revision, archivedAt }) => (
              <article className="panel agent-card" key={value.id}>
                <div className="agent-card-top">
                  <span className="agent-avatar">{value.icon || <Bot size={23} />}</span>
                  <span className="badge">
                    {archivedAt ? 'Archived' : value.state === 'draft' ? 'Draft' : 'Published'}
                  </span>
                </div>
                <Link to={`/agents/${value.id}`} className="agent-card-title">
                  <h2>{value.name}</h2>
                  <ArrowRight size={16} />
                </Link>
                <p className="agent-card-description">
                  {value.description || 'No description added.'}
                </p>
                <div className="agent-tags">
                  {value.tags.map((item) => (
                    <span key={item} className="badge muted-badge">
                      {item}
                    </span>
                  ))}
                </div>
                <div className="agent-card-meta">
                  <span>{value.runtime.runtimeId}</span>
                  <span>
                    {value.inputPorts.length} in · {value.outputPorts.length} out
                  </span>
                </div>
                <div className="agent-card-footer">
                  <Link to={`/agents/${value.id}`} className="agent-text-link">
                    {value.state === 'draft' ? 'Edit draft' : 'View details'}
                  </Link>
                  <div className="agent-actions">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Duplicate ${value.name}`}
                      disabled={busy || Boolean(archivedAt)}
                      onClick={() =>
                        void perform(async () => {
                          const copy = await agentApi.action(value.id, 'duplicate', {
                            expectedRevision: revision,
                          });
                          navigate(`/agents/${copy.value.id}`);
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
        title={`Archive ${archive?.name ?? 'agent'}?`}
        description="This removes the agent from the active library. Published versions and existing history are preserved."
        confirmLabel="Archive agent"
        destructive
        onConfirm={async () => {
          if (!archive) return;
          await agentApi.action(archive.id, 'archive', { expectedRevision: archive.revision });
          await client.invalidateQueries({ queryKey: ['agents'] });
        }}
      />
    </div>
  );
}
