import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  History,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  JsonObjectSchema,
  JsonSchemaSchema,
  JsonValueSchema,
  type AgentDefinition,
  type PortDefinition,
} from '@swarm-studio/domain';
import type { AgentCatalog, AgentDiagnostic, AgentResource } from '@swarm-studio/shared/agent-api';
import { Button, ConfirmDialog } from '../../components/ui/index.js';
import { ApiError } from '../../lib/api.js';
import { agentApi, exportUrl, useAgent, useCatalog, useVersions } from './api.js';
import { CheckField, NumberField, SelectField, TextField } from './fields.js';
import { emptyAgent, movePort, newPort } from './form.js';
import './agents.css';

type Tab = 'Identity' | 'Runtime' | 'Ports' | 'Tools' | 'Behavior';
type Buffers = Record<string, { raw: string; error: string }>;
export function AgentNodePreview({ value }: { value: AgentDefinition }) {
  return (
    <section className="agent-preview-panel" aria-label="Live agent node preview">
      <p className="eyebrow">Live node preview</p>
      <div className="agent-node">
        <div className="agent-node-heading">
          <span className="agent-avatar">{value.icon || <Bot size={22} />}</span>
          <div>
            <h3>{value.name || 'Untitled agent'}</h3>
            <p>{value.runtime.runtimeId || 'Choose a runtime'}</p>
          </div>
        </div>
        <div className="agent-node-ports">
          <div>
            <p>INPUTS</p>
            {value.inputPorts.length ? (
              value.inputPorts.map((port) => (
                <span className="agent-preview-port input" key={port.id}>
                  <i />
                  {port.name || 'Unnamed input'}
                </span>
              ))
            ) : (
              <small>No inputs</small>
            )}
          </div>
          <div>
            <p>OUTPUTS</p>
            {value.outputPorts.length ? (
              value.outputPorts.map((port) => (
                <span className="agent-preview-port output" key={port.id}>
                  {port.name || 'Unnamed output'}
                  <i />
                </span>
              ))
            ) : (
              <small>No outputs</small>
            )}
          </div>
        </div>
      </div>
      <p className="agent-help">
        Configuration preview · publish and assemble this agent in a swarm to execute supported
        runtimes.
      </p>
    </section>
  );
}
export function AgentBuilder() {
  const { id, versionId } = useParams<{ id: string; versionId: string }>();
  const query = useAgent(id, versionId);
  if (id && query.isPending)
    return (
      <div className="page" role="status">
        Loading agent definition…
      </div>
    );
  if (id && query.isError)
    return (
      <div className="page error-banner" role="alert">
        {query.error.message}
        <Button onClick={() => void query.refetch()}>Retry agent</Button>
      </div>
    );
  return <AgentEditor key={`${id ?? 'new'}:${versionId ?? ''}`} initialResource={query.data} />;
}
function AgentEditor({ initialResource }: { initialResource: AgentResource | undefined }) {
  const { id, versionId } = useParams<{ id: string; versionId: string }>();
  const query = useAgent(id, versionId);
  const catalog = useCatalog();
  const [historyCursor, setHistoryCursor] = useState('');
  const versions = useVersions(id, historyCursor);
  const navigate = useNavigate();
  const client = useQueryClient();
  const [form, setForm] = useState<AgentDefinition>(() => initialResource?.value ?? emptyAgent());
  const [revision, setRevision] = useState(initialResource?.revision ?? 0);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>('Identity');
  const [buffers, setBuffers] = useState<Buffers>({});
  const [diagnostics, setDiagnostics] = useState<AgentDiagnostic[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<string>();
  useEffect(() => {
    const prevent = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const confirmLinkNavigation = (event: MouseEvent) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
        return;
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.hasAttribute('download') ||
        anchor.target === '_blank'
      )
        return;
      const destination = new URL(anchor.href, window.location.href);
      if (
        destination.origin !== window.location.origin ||
        destination.href === window.location.href
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setPendingNavigation(`${destination.pathname}${destination.search}${destination.hash}`);
    };
    document.addEventListener('click', confirmLinkNavigation, true);
    return () => document.removeEventListener('click', confirmLinkNavigation, true);
  }, [dirty]);
  const readOnly =
    form.state === 'published' || Boolean(versionId) || Boolean(query.data?.archivedAt);
  function change(patch: Partial<AgentDefinition>) {
    setForm((current) => ({ ...current, ...patch }) as AgentDefinition);
    setDirty(true);
    setNotice('');
  }
  function jsonField(
    key: string,
    label: string,
    value: unknown,
    commit: (value: unknown) => void,
    kind: 'object' | 'schema' | 'value' = 'object',
  ) {
    const buffer = buffers[key];
    return (
      <div className="agent-json-field">
        <TextField
          label={label}
          multiline
          value={buffer?.raw ?? JSON.stringify(value, null, 2)}
          onChange={(raw) => {
            let message = '';
            try {
              const parsed: unknown = JSON.parse(raw);
              const result = (
                kind === 'object'
                  ? JsonObjectSchema
                  : kind === 'schema'
                    ? JsonSchemaSchema
                    : JsonValueSchema
              ).safeParse(parsed);
              if (!result.success)
                throw new Error(
                  kind === 'schema'
                    ? 'Use a JSON object or boolean schema.'
                    : kind === 'object'
                      ? 'Use a JSON object.'
                      : 'Use a JSON value.',
                );
              commit(result.data);
            } catch (cause) {
              message = cause instanceof Error ? cause.message : 'Invalid JSON';
            }
            setBuffers((current) => ({ ...current, [key]: { raw, error: message } }));
            setDirty(true);
          }}
        />
        {buffer?.error && (
          <p className="ui-field-error" role="alert">
            {buffer.error}
          </p>
        )}
      </div>
    );
  }
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (cause) {
      if (cause instanceof ApiError) setDiagnostics(cause.diagnostics);
      setError(
        cause instanceof ApiError && cause.status === 409
          ? 'This agent changed in another tab. Your edits are preserved. Copy your changes before reloading the latest revision.'
          : cause instanceof Error
            ? cause.message
            : 'The action failed.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (Object.values(buffers).some((buffer) => buffer.error)) {
      setError('Correct invalid JSON in the editor before saving.');
      return;
    }
    await perform(async () => {
      const validation = await agentApi.validate(form);
      setDiagnostics(validation.diagnostics);
      if (!validation.valid) {
        setError('Resolve the validation issues before saving.');
        return;
      }
      const saved = await agentApi.save(id, form, revision);
      setForm(saved.value);
      setRevision(saved.revision);
      setDirty(false);
      setBuffers({});
      client.setQueryData(['agents', saved.value.id, undefined], saved);
      await client.invalidateQueries({ queryKey: ['agents'] });
      setNotice('Draft saved to the local database.');
      if (!id) navigate(`/agents/${saved.value.id}`, { replace: true });
    });
  }
  function updatePort(
    direction: 'input' | 'output',
    index: number,
    patch: Partial<PortDefinition>,
  ) {
    const key = direction === 'input' ? 'inputPorts' : 'outputPorts';
    change({ [key]: form[key].map((port, i) => (i === index ? { ...port, ...patch } : port)) });
  }
  function renderPorts(direction: 'input' | 'output') {
    const key = direction === 'input' ? 'inputPorts' : 'outputPorts';
    const ports = form[key];
    return (
      <section className="agent-port-section">
        <div className="agent-section-heading">
          <div>
            <h2>{direction === 'input' ? 'Input ports' : 'Output ports'}</h2>
            <p>
              {direction === 'input'
                ? 'The information this agent receives.'
                : 'The structured results this agent produces.'}
            </p>
          </div>
          <Button
            variant="secondary"
            onClick={() => change({ [key]: [...ports, newPort(direction, ports)] })}
          >
            <Plus size={14} />
            Add {direction}
          </Button>
        </div>
        {ports.length === 0 && (
          <p className="agent-help">No {direction} ports. Add the interface your agent needs.</p>
        )}
        {ports.map((port, index) => (
          <article key={port.id} className="agent-port-editor">
            <div className="agent-port-heading">
              <span className="badge">
                {direction} {index + 1}
              </span>
              <code title="Stable port ID">{port.id}</code>
              <div className="agent-actions">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Move ${port.name} up`}
                  disabled={index === 0}
                  onClick={() => change({ [key]: movePort(ports, index, -1) })}
                >
                  <ChevronUp size={15} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Move ${port.name} down`}
                  disabled={index === ports.length - 1}
                  onClick={() => change({ [key]: movePort(ports, index, 1) })}
                >
                  <ChevronDown size={15} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${port.name}`}
                  onClick={() => {
                    change({ [key]: ports.filter((item) => item.id !== port.id) });
                    setBuffers((current) =>
                      Object.fromEntries(
                        Object.entries(current).filter(([name]) => !name.startsWith(`${port.id}:`)),
                      ),
                    );
                  }}
                >
                  <Trash2 size={15} />
                </Button>
              </div>
            </div>
            <div className="agent-form-grid">
              <TextField
                label="Port name"
                value={port.name}
                onChange={(name) => updatePort(direction, index, { name })}
              />
              <SelectField
                label="Data type preset"
                value=""
                options={[
                  { value: '', label: 'Choose preset…' },
                  ...(catalog.data?.presets ?? []).map((preset) => ({
                    value: preset.id,
                    label: preset.name,
                  })),
                ]}
                onChange={(presetId) => {
                  const preset = catalog.data?.presets.find((item) => item.id === presetId);
                  if (preset) {
                    const updated = { ...port, schema: preset.schema };
                    if (preset.semanticType) updated.semanticType = preset.semanticType;
                    else delete updated.semanticType;
                    updatePort(direction, index, updated);
                    setBuffers((current) => {
                      const next = { ...current };
                      delete next[`${port.id}:schema`];
                      return next;
                    });
                  }
                }}
              />
              <TextField
                label="Port description"
                value={port.description}
                onChange={(description) => updatePort(direction, index, { description })}
              />
              <SelectField
                label="Cardinality"
                value={port.cardinality}
                options={['one', 'many']}
                onChange={(cardinality) =>
                  updatePort(direction, index, {
                    cardinality: cardinality as PortDefinition['cardinality'],
                  })
                }
              />
              <SelectField
                label="Sensitivity"
                value={port.sensitivity}
                options={['public', 'internal', 'confidential', 'restricted']}
                onChange={(sensitivity) =>
                  updatePort(direction, index, {
                    sensitivity: sensitivity as PortDefinition['sensitivity'],
                  })
                }
              />
              <TextField
                label="Semantic type (optional)"
                value={port.semanticType ?? ''}
                onChange={(semanticType) => {
                  const next = { ...port };
                  if (semanticType) next.semanticType = semanticType;
                  else delete next.semanticType;
                  updatePort(direction, index, next);
                }}
              />
            </div>
            <CheckField
              label="Required port"
              checked={port.required}
              onChange={(required) => updatePort(direction, index, { required })}
            />
            {jsonField(
              `${port.id}:schema`,
              'JSON Schema',
              port.schema,
              (schema) =>
                updatePort(direction, index, { schema: schema as PortDefinition['schema'] }),
              'schema',
            )}
            {direction === 'input' && (
              <>
                <CheckField
                  label="Use default value"
                  checked={Object.hasOwn(port, 'default')}
                  onChange={(enabled) => {
                    if (enabled) updatePort(direction, index, { default: null });
                    else {
                      const next = { ...port };
                      delete next.default;
                      change({ inputPorts: ports.map((item, i) => (i === index ? next : item)) });
                      setBuffers((current) => {
                        const nextBuffers = { ...current };
                        delete nextBuffers[`${port.id}:default`];
                        return nextBuffers;
                      });
                    }
                  }}
                />
                {Object.hasOwn(port, 'default') &&
                  jsonField(
                    `${port.id}:default`,
                    'Default value (JSON)',
                    port.default,
                    (value) =>
                      updatePort(direction, index, { default: value as PortDefinition['default'] }),
                    'value',
                  )}
              </>
            )}
            <TextField
              label="Example payload (JSON, optional)"
              multiline
              value={buffers[`${port.id}:example`]?.raw ?? ''}
              onChange={(raw) =>
                setBuffers((current) => ({
                  ...current,
                  [`${port.id}:example`]: { raw, error: '' },
                }))
              }
            />
            <Button
              variant="secondary"
              onClick={() =>
                void perform(async () => {
                  if (buffers[`${port.id}:schema`]?.error || buffers[`${port.id}:default`]?.error)
                    throw new Error('Correct this port’s invalid JSON before validation.');
                  const raw = buffers[`${port.id}:example`]?.raw;
                  let example: unknown;
                  try {
                    if (raw?.trim()) example = JSON.parse(raw);
                  } catch {
                    throw new Error('Example payload must be valid JSON.');
                  }
                  const result = await agentApi.validatePort(port, example);
                  setDiagnostics(result.diagnostics);
                  setNotice(
                    result.valid
                      ? 'Port schema and example are valid.'
                      : 'Port validation found issues.',
                  );
                })
              }
            >
              <Check size={14} />
              Validate port and example
            </Button>
          </article>
        ))}
      </section>
    );
  }
  return (
    <div className="page agent-builder">
      <ConfirmDialog
        open={Boolean(pendingNavigation)}
        onOpenChange={(open) => {
          if (!open) setPendingNavigation(undefined);
        }}
        title="Leave unsaved changes?"
        description="Your current edits have not been saved. Save this draft before leaving to keep them."
        confirmLabel="Discard changes and leave"
        destructive
        onConfirm={() => {
          const destination = pendingNavigation;
          setPendingNavigation(undefined);
          setDirty(false);
          if (destination) navigate(destination);
        }}
      />

      <Link to="/agents" className="agent-back">
        <ArrowLeft size={14} />
        Agent library
      </Link>
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {query.data?.archivedAt
              ? 'Archived definition'
              : readOnly
                ? 'Immutable definition'
                : 'Custom agent builder'}
          </p>
          <h1>
            {form.name || 'Create an agent'}
            <span className="heading-dot">.</span>
          </h1>
          <p className="page-description">
            {readOnly
              ? query.data?.archivedAt
                ? 'Archived · read only'
                : `Published version ${form.versionId ?? ''} · read only`
              : 'Give your agent a purpose, an interface and clear boundaries.'}
          </p>
        </div>
        <div className="agent-actions">
          {id && (
            <>
              <Button variant="secondary" onClick={() => setHistory(!history)}>
                <History size={15} />
                History
              </Button>
              <a className="ui-button ui-button-secondary" href={exportUrl(id, versionId)} download>
                <Download size={15} />
                Export JSON
              </a>
            </>
          )}
          {readOnly ? (
            <Button
              disabled={busy || Boolean(query.data?.archivedAt)}
              onClick={() =>
                void perform(async () => {
                  const saved = await agentApi.action(id!, 'draft', {
                    versionId: form.versionId,
                    expectedRevision: revision,
                  });
                  setForm(saved.value);
                  setRevision(saved.revision);
                  setDirty(false);
                  client.setQueryData(['agents', id, undefined], saved);
                  await client.invalidateQueries({ queryKey: ['agents'] });
                  navigate(`/agents/${id}`);
                })
              }
            >
              Create new draft
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                disabled={!id || dirty || busy}
                onClick={() =>
                  void perform(async () => {
                    const published = await agentApi.action(id!, 'publish', {
                      expectedRevision: revision,
                    });
                    setForm(published.value);
                    setRevision(published.revision);
                    setDirty(false);
                    await client.invalidateQueries({ queryKey: ['agents'] });
                    await client.invalidateQueries({ queryKey: ['agent-versions'] });
                    setNotice('Version published. This definition is immutable.');
                  })
                }
              >
                Publish version
              </Button>
              <Button
                disabled={busy || Object.values(buffers).some((buffer) => Boolean(buffer.error))}
                onClick={() => void save()}
              >
                <Save size={15} />
                {busy ? 'Working…' : 'Save draft'}
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="agent-status">
        <span className="badge">{form.state}</span>
        <span>
          {dirty
            ? 'Unsaved changes'
            : id
              ? `Revision ${revision} · saved locally`
              : 'New definition · not saved'}
        </span>
      </div>
      {catalog.isError && (
        <p className="error-banner" role="alert">
          {catalog.error.message}
          <Button variant="secondary" onClick={() => void catalog.refetch()}>
            Retry configuration catalog
          </Button>
        </p>
      )}
      {query.data && query.data.revision !== revision && (
        <p className="agent-runtime-notice">
          A newer database revision is available. This editor preserves your current values. Copy
          any unsaved changes before reloading.
        </p>
      )}
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="agent-notice" role="status">
          {notice}
        </p>
      )}
      {diagnostics.length > 0 && (
        <ul className="agent-diagnostics" aria-label="Validation issues">
          {diagnostics.map((item, index) => (
            <li key={index}>
              <strong>{item.path}</strong> {item.message}
            </li>
          ))}
        </ul>
      )}
      {history && (
        <section className="panel agent-history">
          <h2>Published history</h2>
          {versions.isPending ? (
            <p>Loading history…</p>
          ) : versions.isError ? (
            <p role="alert">{versions.error.message}</p>
          ) : versions.data?.items.length ? (
            <ul>
              {versions.data.items.map((version) => (
                <li key={version.versionId}>
                  <Link to={`/agents/${id}/versions/${version.versionId}`}>
                    {version.versionId} · {new Date(version.publishedAt).toLocaleString()}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p>No published versions yet.</p>
          )}
          <div className="agent-actions">
            {historyCursor && (
              <Button variant="secondary" onClick={() => setHistoryCursor('')}>
                First page
              </Button>
            )}
            {versions.data?.nextCursor && (
              <Button
                variant="secondary"
                onClick={() => setHistoryCursor(versions.data!.nextCursor!)}
              >
                Next page
              </Button>
            )}
          </div>
        </section>
      )}
      <div className="agent-builder-layout">
        <section className="panel agent-editor">
          <div role="tablist" aria-label="Agent configuration sections" className="agent-tabs">
            {(['Identity', 'Runtime', 'Ports', 'Tools', 'Behavior'] as const).map((item) => (
              <button
                key={item}
                id={`tab-${item}`}
                role="tab"
                aria-selected={tab === item}
                aria-controls="agent-tab-panel"
                tabIndex={tab === item ? 0 : -1}
                onClick={() => setTab(item)}
                onKeyDown={(event) => {
                  const tabs: Tab[] = ['Identity', 'Runtime', 'Ports', 'Tools', 'Behavior'];
                  const index = tabs.indexOf(item);
                  const next =
                    event.key === 'ArrowRight'
                      ? tabs[(index + 1) % tabs.length]
                      : event.key === 'ArrowLeft'
                        ? tabs[(index + tabs.length - 1) % tabs.length]
                        : undefined;
                  if (next) {
                    event.preventDefault();
                    setTab(next);
                    document.getElementById(`tab-${next}`)?.focus();
                  }
                }}
              >
                {item}
              </button>
            ))}
          </div>
          <div role="tabpanel" id="agent-tab-panel" aria-labelledby={`tab-${tab}`}>
            <fieldset disabled={readOnly || busy} className="agent-fieldset">
              {tab === 'Identity' && (
                <>
                  <div className="agent-section-heading">
                    <div>
                      <h2>Identity & purpose</h2>
                      <p>There are no built-in roles. The instructions define the expertise.</p>
                    </div>
                    <Bot size={23} />
                  </div>
                  <div className="agent-form-grid">
                    <TextField
                      label="Agent name"
                      value={form.name}
                      placeholder="e.g. Research companion"
                      onChange={(name) => change({ name })}
                    />
                    <TextField
                      label="Icon (text or emoji)"
                      value={form.icon ?? ''}
                      placeholder="✦"
                      onChange={(icon) => change({ icon: icon || null })}
                    />
                  </div>
                  <TextField
                    label="Description"
                    multiline
                    value={form.description}
                    onChange={(description) => change({ description })}
                  />
                  <TextField
                    label="Tags (comma separated)"
                    value={buffers.tags?.raw ?? form.tags.join(', ')}
                    onChange={(tags) => {
                      setBuffers((current) => ({ ...current, tags: { raw: tags, error: '' } }));
                      change({
                        tags: tags
                          .split(',')
                          .map((tag) => tag.trim())
                          .filter(Boolean),
                      });
                    }}
                  />
                  <TextField
                    label="System instructions"
                    multiline
                    value={form.systemInstructions}
                    placeholder="Describe how this agent should reason, work and respond…"
                    onChange={(systemInstructions) => change({ systemInstructions })}
                  />
                  <TextField
                    label="Role and responsibilities (optional)"
                    multiline
                    value={form.roleDescription}
                    onChange={(roleDescription) => change({ roleDescription })}
                  />
                </>
              )}
              {tab === 'Runtime' && (
                <RuntimeEditor
                  form={form}
                  change={change}
                  catalog={catalog.data}
                  jsonField={jsonField}
                />
              )}
              {tab === 'Ports' && (
                <>
                  {renderPorts('input')}
                  {renderPorts('output')}
                </>
              )}
              {tab === 'Tools' && (
                <>
                  <div className="agent-section-heading">
                    <div>
                      <h2>Tools & permissions</h2>
                      <p>Grant only the capabilities this agent needs.</p>
                    </div>
                  </div>
                  {catalog.isError && <p role="alert">{catalog.error.message}</p>}
                  {catalog.data?.tools.length === 0 && (
                    <p className="agent-help">
                      No tools are registered. Tool execution and registry integrations arrive in a
                      later milestone.
                    </p>
                  )}
                  {catalog.data?.tools.map((tool) => {
                    const grant = form.tools.find((item) => item.toolId === tool.id);
                    return (
                      <section key={tool.id} className="agent-port-editor">
                        <CheckField
                          label={tool.name}
                          checked={Boolean(grant)}
                          onChange={(enabled) =>
                            change({
                              tools: enabled
                                ? [
                                    ...form.tools,
                                    {
                                      toolId: tool.id,
                                      version: tool.version,
                                      resourcePermissions: {},
                                      approval: 'always',
                                    },
                                  ]
                                : form.tools.filter((item) => item.toolId !== tool.id),
                            })
                          }
                        />
                        <p className="agent-help">
                          {tool.description} {tool.unavailableReason}
                        </p>
                        {grant && (
                          <>
                            <SelectField
                              label={`${tool.name} approval policy`}
                              value={grant.approval}
                              options={['always', 'policy', 'never']}
                              onChange={(approval) =>
                                change({
                                  tools: form.tools.map((item) =>
                                    item.toolId === tool.id
                                      ? {
                                          ...item,
                                          approval: approval as 'always' | 'policy' | 'never',
                                        }
                                      : item,
                                  ),
                                })
                              }
                            />
                            {jsonField(
                              `tool:${tool.id}`,
                              `${tool.name} resource permissions`,
                              grant.resourcePermissions,
                              (value) =>
                                change({
                                  tools: form.tools.map((item) =>
                                    item.toolId === tool.id
                                      ? {
                                          ...item,
                                          resourcePermissions:
                                            value as typeof item.resourcePermissions,
                                        }
                                      : item,
                                  ),
                                }),
                            )}
                          </>
                        )}
                      </section>
                    );
                  })}
                  {form.tools
                    .filter(
                      (grant) => !catalog.data?.tools.some((tool) => tool.id === grant.toolId),
                    )
                    .map((grant) => (
                      <section key={grant.toolId} className="agent-port-editor">
                        <h3>{grant.toolId}</h3>
                        <p className="agent-help">
                          Unresolved imported tool grant · version {grant.version}. This grant is
                          preserved until you revoke it.
                        </p>
                        <Button
                          variant="danger"
                          onClick={() =>
                            change({
                              tools: form.tools.filter((item) => item.toolId !== grant.toolId),
                            })
                          }
                        >
                          Revoke {grant.toolId}
                        </Button>
                      </section>
                    ))}
                </>
              )}
              {tab === 'Behavior' && <BehaviorEditor form={form} change={change} />}
            </fieldset>
          </div>
        </section>
        <aside className="agent-builder-aside">
          <AgentNodePreview value={form} />
          <section className="panel agent-design-note">
            <span className="eyebrow">Designed by you</span>
            <h3>One universal agent.</h3>
            <p>
              Engineering, research, email or quality assurance—your configuration defines the work.
            </p>
            <p>Publishing locks a version. Future runs will pin that exact definition.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

type EditorProps = { form: AgentDefinition; change: (patch: Partial<AgentDefinition>) => void };
function RuntimeEditor({
  form,
  change,
  catalog,
  jsonField,
}: EditorProps & {
  catalog: AgentCatalog | undefined;
  jsonField: (
    key: string,
    label: string,
    value: unknown,
    commit: (value: unknown) => void,
    kind?: 'object' | 'schema' | 'value',
  ) => React.ReactNode;
}) {
  const descriptor = catalog?.runtimes.find((item) => item.id === form.runtime.runtimeId);
  const update = (patch: Partial<AgentDefinition['runtime']>) =>
    change({ runtime: { ...form.runtime, ...patch } });
  return (
    <>
      <div className="agent-section-heading">
        <div>
          <h2>Runtime configuration</h2>
          <p>Provider independent metadata, ready for a future runtime adapter.</p>
        </div>
      </div>
      <SelectField
        label="Runtime profile"
        value={descriptor ? descriptor.id : '__custom'}
        options={[
          ...(catalog?.runtimes ?? []).map((runtime) => ({
            value: runtime.id,
            label: runtime.name,
          })),
          { value: '__custom', label: 'Other runtime ID (advanced)' },
        ]}
        onChange={(runtimeId) => {
          if (runtimeId !== '__custom') update({ runtimeId });
          else update({ runtimeId: 'unregistered' });
        }}
      />
      {(!descriptor || form.runtime.runtimeId === 'unregistered') && (
        <TextField
          label="Runtime ID"
          value={form.runtime.runtimeId}
          onChange={(runtimeId) => update({ runtimeId })}
        />
      )}
      <p className="agent-runtime-notice">
        {descriptor?.executionAvailable
          ? descriptor.description
          : (descriptor?.unavailableReason ??
            'This runtime is not registered. Its imported configuration is preserved; execution is unavailable.')}
      </p>
      {descriptor?.capabilities && (
        <p className="agent-runtime-notice" aria-label="Runtime capabilities">
          Adapter v{descriptor.adapterVersion}.{' '}
          {descriptor.capabilities.streaming ? 'Streaming available.' : 'Streaming unavailable.'}{' '}
          {descriptor.capabilities.cancellation
            ? 'Cancellation supported.'
            : 'Provider cancellation unavailable.'}{' '}
          {descriptor.capabilities.persistentSessions
            ? 'Persistent sessions supported.'
            : 'Persistent sessions unavailable.'}{' '}
          {descriptor.capabilities.usage
            ? 'Usage reporting supported.'
            : 'Usage reporting unavailable.'}
        </p>
      )}
      {descriptor?.supports.model && (
        <TextField
          label="Model identifier"
          value={form.runtime.model ?? ''}
          onChange={(model) => {
            const runtime = { ...form.runtime };
            if (model) runtime.model = model;
            else delete runtime.model;
            change({ runtime });
          }}
        />
      )}
      <div className="agent-form-grid">
        <SelectField
          label="Credential reference"
          value={form.runtime.credentialRef ?? ''}
          options={[
            { value: '', label: 'No credential reference' },
            ...(catalog?.credentialReferences ?? []).map((ref) => ({
              value: ref.id,
              label: `${ref.label} (${ref.provider})`,
            })),
            ...(form.runtime.credentialRef &&
            !catalog?.credentialReferences.some((ref) => ref.id === form.runtime.credentialRef)
              ? [
                  {
                    value: form.runtime.credentialRef,
                    label: `${form.runtime.credentialRef} (unresolved)`,
                  },
                ]
              : []),
          ]}
          onChange={(credentialRef) => update({ credentialRef: credentialRef || null })}
        />
        {(descriptor?.supports.workspace || form.runtime.workspaceId) && (
          <SelectField
            label="Working environment"
            value={form.runtime.workspaceId ?? ''}
            options={[
              { value: '', label: 'No workspace' },
              ...(catalog?.workspaces ?? []).map((workspace) => ({
                value: workspace.id,
                label: workspace.name,
              })),
              ...(form.runtime.workspaceId &&
              !catalog?.workspaces.some((item) => item.id === form.runtime.workspaceId)
                ? [
                    {
                      value: form.runtime.workspaceId,
                      label: `${form.runtime.workspaceId} (unresolved)`,
                    },
                  ]
                : []),
            ]}
            onChange={(workspaceId) => update({ workspaceId: workspaceId || null })}
          />
        )}
        <NumberField
          label="Runtime timeout (ms)"
          value={form.runtime.timeoutMs}
          onChange={(timeoutMs) => update({ timeoutMs: timeoutMs ?? 0 })}
        />
      </div>
      {jsonField('runtime-config', 'Runtime configuration (JSON)', form.runtime.config, (config) =>
        update({ config: config as AgentDefinition['runtime']['config'] }),
      )}
      <details className="agent-help">
        <summary>Runtime configuration schema</summary>
        <pre>{JSON.stringify(descriptor?.configSchema ?? {}, null, 2)}</pre>
      </details>
      {descriptor?.reasoningSchema && (
        <>
          {jsonField(
            'runtime-reasoning',
            'Reasoning configuration (JSON)',
            form.runtime.config.reasoning ?? {},
            (reasoning) =>
              update({
                config: {
                  ...form.runtime.config,
                  reasoning: reasoning as AgentDefinition['runtime']['config'][string],
                },
              }),
          )}
          <details className="agent-help">
            <summary>Reasoning schema</summary>
            <pre>{JSON.stringify(descriptor.reasoningSchema, null, 2)}</pre>
          </details>
        </>
      )}
      <p className="agent-help">
        Store secrets in the credential store. This definition stores reference IDs only.
      </p>
    </>
  );
}
function BehaviorEditor({ form, change }: EditorProps) {
  const memory = (patch: Partial<AgentDefinition['memory']>) =>
    change({ memory: { ...form.memory, ...patch } });
  const lifecycle = (patch: Partial<AgentDefinition['lifecycle']>) =>
    change({ lifecycle: { ...form.lifecycle, ...patch } });
  return (
    <>
      <div className="agent-section-heading">
        <div>
          <h2>Behavior & boundaries</h2>
          <p>Explicit activation, memory and finite execution budgets.</p>
        </div>
      </div>
      <div className="agent-form-grid">
        <SelectField
          label="Activation mode"
          value={form.activation.mode}
          options={['manual', 'required_inputs', 'any_input', 'message']}
          onChange={(mode) =>
            change({
              activation: {
                ...form.activation,
                mode: mode as AgentDefinition['activation']['mode'],
              },
            })
          }
        />
        <SelectField
          label="Memory mode"
          value={form.memory.mode}
          options={['stateless', 'session']}
          onChange={(mode) => memory({ mode: mode as 'stateless' | 'session' })}
        />
      </div>
      <CheckField
        label="Allow reactivation"
        checked={form.activation.allowReactivation}
        onChange={(allowReactivation) =>
          change({ activation: { ...form.activation, allowReactivation } })
        }
      />
      <CheckField
        label="Include run memory"
        checked={form.memory.includeRunMemory}
        onChange={(includeRunMemory) => memory({ includeRunMemory })}
      />
      <CheckField
        label="Summarize history"
        checked={form.memory.summarization}
        onChange={(summarization) => memory({ summarization })}
      />
      <div className="agent-form-grid">
        <NumberField
          label="Maximum context tokens"
          value={form.memory.maxContextTokens}
          onChange={(value) => memory({ maxContextTokens: value ?? 0 })}
        />
        <NumberField
          label="Maximum history turns"
          value={form.memory.maxHistoryTurns}
          onChange={(value) => memory({ maxHistoryTurns: value ?? 0 })}
        />
        <NumberField
          label="Memory retention (days)"
          value={form.memory.retentionDays}
          nullable
          onChange={(retentionDays) => memory({ retentionDays })}
        />
      </div>
      <p className="agent-help">
        Session context requires support from the selected runtime. Knowledge integrations are not
        available yet.
      </p>
      <h3>Execution limits</h3>
      <div className="agent-form-grid">
        {(
          [
            ['maxTurns', 'Maximum turns'],
            ['maxMessages', 'Maximum messages'],
            ['maxToolCalls', 'Maximum tool calls'],
            ['maxRevisions', 'Maximum revisions'],
            ['maxDurationMs', 'Maximum duration (ms)'],
            ['maxConcurrency', 'Maximum concurrency'],
            ['maxTokens', 'Maximum tokens'],
            ['maxCostUsd', 'Maximum cost (USD)'],
          ] as const
        ).map(([key, label]) => (
          <NumberField
            key={key}
            label={label}
            value={form.limits[key]}
            nullable={key === 'maxTokens' || key === 'maxCostUsd'}
            onChange={(value) => change({ limits: { ...form.limits, [key]: value } })}
          />
        ))}
        <SelectField
          label="Cost accounting"
          value={form.limits.costAccounting}
          options={['best_effort', 'required']}
          onChange={(costAccounting) =>
            change({
              limits: {
                ...form.limits,
                costAccounting: costAccounting as 'best_effort' | 'required',
              },
            })
          }
        />
      </div>
      <h3>Completion & recovery</h3>
      <div className="agent-form-grid">
        <SelectField
          label="Completion policy"
          value={form.lifecycle.completion}
          options={['explicit', 'outputs_ready', 'turn_complete']}
          onChange={(completion) =>
            lifecycle({ completion: completion as AgentDefinition['lifecycle']['completion'] })
          }
        />
        <SelectField
          label="On error"
          value={form.lifecycle.onError}
          options={['fail', 'pause']}
          onChange={(onError) => lifecycle({ onError: onError as 'fail' | 'pause' })}
        />
        <NumberField
          label="Idle timeout (ms)"
          value={form.lifecycle.idleTimeoutMs}
          nullable
          onChange={(idleTimeoutMs) => lifecycle({ idleTimeoutMs })}
        />
        <NumberField
          label="Maximum retry attempts (including first)"
          value={form.lifecycle.retry.maxAttempts}
          onChange={(value) =>
            lifecycle({ retry: { ...form.lifecycle.retry, maxAttempts: value ?? 0 } })
          }
        />
        <NumberField
          label="Initial retry delay (ms)"
          value={form.lifecycle.retry.initialDelayMs}
          onChange={(value) =>
            lifecycle({ retry: { ...form.lifecycle.retry, initialDelayMs: value ?? 0 } })
          }
        />
        <NumberField
          label="Maximum retry delay (ms)"
          value={form.lifecycle.retry.maxDelayMs}
          onChange={(value) =>
            lifecycle({ retry: { ...form.lifecycle.retry, maxDelayMs: value ?? 0 } })
          }
        />
        <SelectField
          label="Retry backoff"
          value={form.lifecycle.retry.backoff}
          options={['fixed', 'exponential']}
          onChange={(backoff) =>
            lifecycle({
              retry: { ...form.lifecycle.retry, backoff: backoff as 'fixed' | 'exponential' },
            })
          }
        />
      </div>
    </>
  );
}
