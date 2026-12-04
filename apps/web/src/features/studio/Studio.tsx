import * as Dialog from '@radix-ui/react-dialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useStore } from 'zustand';
import {
  ReactFlow,
  ConnectionMode,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  MarkerType,
  useReactFlow,
  type Edge,
  type NodeChangeset,
  type Connection,
  type IsValidConnection,
} from '@xyflow/react';
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  Copy,
  Download,
  Flag,
  Focus,
  GripVertical,
  LogIn,
  LogOut,
  Plus,
  Redo2,
  Save,
  Search,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  analyzeDataCycles,
  type PublishedAgentDefinition,
  type SwarmDefinition,
} from '@swarm-studio/domain';
import {
  validateSwarmDesign,
  SwarmEditorResponseSchema,
  type SwarmEditorResponse,
  type SwarmDiagnostic,
} from '@swarm-studio/shared/swarm-api';
import { AgentResourceSchema } from '@swarm-studio/shared/agent-api';
import { useCatalog } from '../agents/api.js';
import { Button, ConfirmDialog, Input } from '../../components/ui/index.js';
import { ApiError, apiRequest } from '../../lib/api.js';
import { useEditorStore } from '../../stores/editor.js';
import { TextField } from '../agents/fields.js';
import { studioApi, usePublishedAgents, useSwarmEditor } from './api.js';
import {
  addAgent,
  addControl,
  emptySwarm,
  serializeLocalSwarm,
  conversationHandles,
  freeCascadePosition,
} from './graph.js';
import { createStudioStore } from './store.js';
import { AutosaveQueue, type SaveStatus } from './autosave.js';
import { DataEdge } from './components/DataEdge.js';
import { CanvasNode, type CanvasFlowNode } from './components/CanvasNode.js';
import { InstanceInspector } from './components/InstanceInspector.js';
import { MappedConnectionDialog } from './components/ConnectionEditor.js';
import { SwarmPolicyEditor } from './components/SwarmPolicyEditor.js';
import { CommunicationMatrix } from './components/CommunicationMatrix.js';
import { setDirectionalPermission } from './communication.js';
import {
  isCommunicationConnection,
  communicationConnectionProblem,
  diagnosticSelection,
  type GraphMode,
} from './graph-view.js';
import {
  assessConnection,
  makeDataConnection,
  connectionLabel,
  connectionLabelOffsets,
  type ConnectionEndpoints,
} from './connections.js';
import '@xyflow/react/dist/style.css';
import './studio.css';
import './connections.css';
const nodeTypes = { agent: CanvasNode, control: CanvasNode };
const edgeTypes = { data: DataEdge };
export function Studio() {
  const { id, versionId } = useParams<{ id: string; versionId: string }>();
  const query = useSwarmEditor(id, versionId);
  if (!id) return <NewSwarm />;
  if (query.isPending)
    return (
      <div className="page" role="status">
        Opening swarm studio…
      </div>
    );
  if (query.isError)
    return (
      <div className="page error-banner" role="alert">
        {query.error.message}
        <Button onClick={() => void query.refetch()}>Retry swarm</Button>
      </div>
    );
  return (
    <ReactFlowProvider>
      <StudioEditor key={`${id}:${versionId ?? ''}`} initial={query.data} />
    </ReactFlowProvider>
  );
}
function NewSwarm() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="page studio-new">
      <Link className="agent-back" to="/swarms">
        <ArrowLeft size={14} />
        Swarm library
      </Link>
      <p className="eyebrow">Composition starts here</p>
      <h1>
        A team built around your idea<span className="heading-dot">.</span>
      </h1>
      <p className="page-description">
        Create a swarm, then bring published agents together on an open canvas.
      </p>
      <form
        className="panel studio-new-form"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError('');
          void studioApi
            .create({ ...emptySwarm(), name })
            .then((resource) => navigate(`/studio/${resource.value.id}`))
            .catch((cause: unknown) =>
              setError(cause instanceof Error ? cause.message : 'Unable to create swarm.'),
            )
            .finally(() => setBusy(false));
        }}
      >
        <TextField
          label="Swarm name"
          value={name}
          placeholder="e.g. Field research team"
          onChange={setName}
        />
        <Button type="submit" disabled={!name.trim() || busy}>
          <Plus size={16} />
          {busy ? 'Creating…' : 'Create swarm'}
        </Button>
        {error && (
          <p role="alert" className="ui-field-error">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
function StudioEditor({ initial }: { initial: SwarmEditorResponse }) {
  const [store] = useState(() =>
    createStudioStore(initial.resource.value, initial.resource.revision),
  );
  const value = useStore(store, (state) => state.value);
  const generation = useStore(store, (state) => state.generation);
  const savedGeneration = useStore(store, (state) => state.savedGeneration);
  const revision = useStore(store, (state) => state.revision);
  const selected = useStore(store, (state) => state.selected);
  const selectedEdge = useStore(store, (state) => state.selectedEdge);
  const canUndo = useStore(store, (state) => state.past.length > 0);
  const canRedo = useStore(store, (state) => state.future.length > 0);
  const canPaste = useStore(store, (state) =>
    Boolean(state.clipboard?.agentNodes.length || state.clipboard?.controlNodes.length),
  );
  const [agents, setAgents] = useState<PublishedAgentDefinition[]>(initial.agents);
  const catalog = useCatalog();
  const [search, setSearch] = useState('');
  const [agentCursor, setAgentCursor] = useState('');
  const library = usePublishedAgents(search, agentCursor);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [error, setError] = useState('');
  const [serverValidation, setServerValidation] = useState<{
    value: SwarmDefinition | null;
    items: SwarmDiagnostic[];
  }>({ value: null, items: [] });
  const serverDiagnostics = serverValidation.value === value ? serverValidation.items : [];
  const setServerDiagnostics = useCallback(
    (items: SwarmDiagnostic[], expectedValue = store.getState().value) => {
      if (expectedValue === store.getState().value)
        setServerValidation({ value: expectedValue, items });
    },
    [store],
  );
  const [working, setWorking] = useState(false);
  const [reload, setReload] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<string>();
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [mappedOpen, setMappedOpen] = useState(false);
  const [pendingConnection, setPendingConnection] = useState<ConnectionEndpoints>();
  const [policyOpen, setPolicyOpen] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [graphMode, setGraphMode] = useState<GraphMode>('data');
  const [selectionNotice, setSelectionNotice] = useState('');
  const layout = useEditorStore();
  const [snap, setSnap] = useState(true);
  const navigate = useNavigate();
  const client = useQueryClient();
  const flow = useReactFlow<CanvasFlowNode>();
  const queue = useRef<AutosaveQueue | null>(null);
  const readOnly = value.state === 'published' || Boolean(initial.resource.archivedAt);
  const dirty = generation !== savedGeneration;
  const diagnostics = useMemo(
    () => validateSwarmDesign(value, agents, catalog.data ? { catalog: catalog.data } : undefined),
    [value, agents, catalog.data],
  );
  const registerAgent = useCallback(
    (agent: PublishedAgentDefinition) =>
      setAgents((current) =>
        current.some((item) => item.id === agent.id && item.versionId === agent.versionId)
          ? current
          : [...current, agent],
      ),
    [],
  );
  useEffect(() => {
    if (readOnly) return;
    const autosave = new AutosaveQueue(
      store,
      (snapshot, expectedRevision) => studioApi.save(snapshot.id, snapshot, expectedRevision),
      (next, cause) => {
        setStatus(next);
        if (cause instanceof Error)
          setError(
            cause instanceof ApiError && cause.status === 409
              ? 'This swarm changed in another tab. Local edits are preserved. Export your local graph before reloading.'
              : cause.message,
          );
        else if (next === 'saved') setError('');
      },
    );
    queue.current = autosave;
    const unsubscribe = store.subscribe((next, previous) => {
      if (next.generation !== previous.generation) autosave.schedule();
    });
    return () => {
      unsubscribe();
      autosave.dispose();
      queue.current = null;
    };
  }, [store, readOnly]);
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener('beforeunload', before);
    if (!dirty) return () => window.removeEventListener('beforeunload', before);
    const link = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
        return;
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.hasAttribute('download') ||
        anchor.target === '_blank'
      )
        return;
      const url = new URL(anchor.href, window.location.href);
      if (
        url.origin !== window.location.origin ||
        (url.pathname === window.location.pathname && url.search === window.location.search)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setPendingNavigation(`${url.pathname}${url.search}${url.hash}`);
    };
    document.addEventListener('click', link, true);
    return () => {
      window.removeEventListener('beforeunload', before);
      document.removeEventListener('click', link, true);
    };
  }, [dirty]);
  useEffect(() => {
    if (readOnly || working) return;
    const keyboard = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      )
        return;
      if (!(event.ctrlKey || event.metaKey)) {
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          store.getState().remove();
        }
        return;
      }
      switch (event.key.toLowerCase()) {
        case 'z':
          event.preventDefault();
          if (event.shiftKey) store.getState().redo();
          else store.getState().undo();
          break;
        case 'y':
          event.preventDefault();
          store.getState().redo();
          break;
        case 'c':
          if (store.getState().selected.length) {
            event.preventDefault();
            store.getState().copy();
            setSelectionNotice('Selected nodes copied.');
          }
          break;
        case 'v':
          event.preventDefault();
          store.getState().paste();
          break;
        case 'd':
          event.preventDefault();
          store.getState().duplicate();
          break;
        case 'a':
          event.preventDefault();
          store
            .getState()
            .select(
              [...store.getState().value.agentNodes, ...store.getState().value.controlNodes].map(
                (node) => node.id,
              ),
            );
          break;
        case 's':
          event.preventDefault();
          void queue.current?.flush();
          break;
      }
    };
    document.addEventListener('keydown', keyboard);
    return () => document.removeEventListener('keydown', keyboard);
  }, [readOnly, working, store]);
  function position() {
    return freeCascadePosition(
      store.getState().value,
      flow.screenToFlowPosition(
        { x: window.innerWidth * 0.5, y: window.innerHeight * 0.45 },
        { snapToGrid: snap },
      ),
    );
  }
  function insertAgent(agent: PublishedAgentDefinition, point = position()) {
    registerAgent(agent);
    store.getState().edit((current) => addAgent(current, agent, point));
    const next = store.getState().value.agentNodes.at(-1);
    if (next) store.getState().select([next.id]);
  }
  async function resolveAgent(id: string, versionId: string, point?: { x: number; y: number }) {
    setError('');
    try {
      const resource = await apiRequest(
        `/api/agents/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`,
        AgentResourceSchema,
      );
      if (resource.value.state !== 'published')
        throw new Error('Only published agent versions can be added.');
      insertAgent(resource.value, point);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to add agent.');
    }
  }
  const nodes = useMemo<CanvasFlowNode[]>(
    () => [
      ...value.agentNodes.map((node) => {
        const agent = agents.find(
          (item) =>
            item.id === node.definition.definitionId &&
            item.versionId === node.definition.versionId,
        );
        return {
          id: node.id,
          type: 'agent' as const,
          position: value.canvas.nodes[node.id] ?? { x: 0, y: 0 },
          selected: selected.includes(node.id),
          data: {
            name: node.overrides.name ?? agent?.name ?? 'Unresolved agent',
            icon: agent?.icon ?? null,
            runtime: agent?.runtime.runtimeId ?? node.definition.definitionId,
            version: node.definition.versionId,
            kind: 'agent',
            inputs: agent?.inputPorts ?? [],
            outputs: agent?.outputPorts ?? [],
            connectable: !readOnly && !working && graphMode !== 'communication',
            communicationVisible: graphMode !== 'data',
            communicationConnectable: !readOnly && !working && graphMode !== 'data',
            valid:
              Boolean(agent) &&
              !diagnostics.some((issue) => issue.severity === 'error' && issue.nodeId === node.id),
          },
        };
      }),
      ...value.controlNodes.map((node) => ({
        id: node.id,
        type: 'control' as const,
        position: value.canvas.nodes[node.id] ?? { x: 0, y: 0 },
        selected: selected.includes(node.id),
        data: {
          name: node.name,
          icon: null,
          runtime: 'Control',
          version: '',
          kind: node.kind,
          inputs: node.inputPorts,
          outputs: node.outputPorts,
          connectable: !readOnly && !working && graphMode !== 'communication',
          communicationVisible: false,
          communicationConnectable: false,
          valid: !diagnostics.some(
            (issue) => issue.severity === 'error' && issue.nodeId === node.id,
          ),
        },
      })),
    ],
    [value, agents, selected, diagnostics, readOnly, working, graphMode],
  );
  const feedbackIds = useMemo(() => new Set(analyzeDataCycles(value).feedbackEdgeIds), [value]);
  const isValidConnection: IsValidConnection<Edge> = (candidate) => {
    if (readOnly || store.getState().locked) return false;
    if (isCommunicationConnection(candidate))
      return (
        graphMode !== 'data' && !communicationConnectionProblem(store.getState().value, candidate)
      );
    if (graphMode === 'communication') return false;
    const assessment = assessConnection(store.getState().value, agents, {
      source: candidate.source,
      target: candidate.target,
      sourceHandle: candidate.sourceHandle ?? null,
      targetHandle: candidate.targetHandle ?? null,
    });
    return assessment.status === 'compatible' || assessment.status === 'unknown';
  };
  function connect(candidate: Connection) {
    if (readOnly || store.getState().locked) return;
    if (isCommunicationConnection(candidate)) {
      const problem =
        graphMode === 'data'
          ? 'Switch to Communication or Combined mode to grant permission.'
          : communicationConnectionProblem(store.getState().value, candidate);
      if (problem) {
        setError(problem);
        return;
      }
      store
        .getState()
        .edit((current) =>
          setDirectionalPermission(current, candidate.source, candidate.target, true),
        );
      const channel = store
        .getState()
        .value.communicationChannels.find(
          (item) => item.senderId === candidate.source && item.recipientId === candidate.target,
        );
      if (channel) store.getState().select([], channel.id);
      setInspectorOpen(true);
      setError('');
      return;
    }
    if (graphMode === 'communication') return;
    const assessment = assessConnection(store.getState().value, agents, candidate);
    if (assessment.status === 'compatible') {
      const edge = makeDataConnection(candidate);
      store
        .getState()
        .edit((current) => ({ ...current, dataConnections: [...current.dataConnections, edge] }));
      store.getState().select([], edge.id);
      setInspectorOpen(true);
    } else if (assessment.status === 'unknown') {
      setPendingConnection(candidate);
      setMappedOpen(true);
    } else setError(assessment.message);
  }
  const labelOffsets = useMemo(
    () => connectionLabelOffsets(value.dataConnections),
    [value.dataConnections],
  );
  const edges = useMemo<Edge[]>(
    () => [
      ...value.dataConnections
        .filter(() => graphMode !== 'communication')
        .map((edge) => ({
          id: edge.id,
          source: edge.source.nodeId,
          target: edge.target.nodeId,
          sourceHandle: edge.source.portId,
          targetHandle: edge.target.portId,
          label: connectionLabel(edge, feedbackIds.has(edge.id)),
          className: [
            feedbackIds.has(edge.id) ? 'studio-feedback-edge' : '',
            edge.condition ? 'studio-conditional-edge' : '',
          ]
            .filter(Boolean)
            .join(' '),
          type: 'data',
          selected: selectedEdge === edge.id,
          style: {
            stroke: !edge.enabled
              ? 'var(--faint)'
              : feedbackIds.has(edge.id)
                ? 'var(--feedback)'
                : 'var(--accent)',
            strokeDasharray: !edge.enabled ? '3 5' : feedbackIds.has(edge.id) ? '8 4' : undefined,
          },
          data: { kind: 'data', labelOffset: labelOffsets.get(edge.id) ?? 0 },
        })),
      ...value.communicationChannels
        .filter(() => graphMode !== 'data')
        .map((edge) => ({
          id: edge.id,
          source: edge.senderId,
          target: edge.recipientId,
          sourceHandle: conversationHandles.output,
          targetHandle: conversationHandles.input,
          label: edge.enabled ? 'Conversation permission' : 'Conversation disabled',
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: edge.enabled ? 'var(--green)' : 'var(--faint)',
          },
          className: 'studio-communication-edge',
          selected: selectedEdge === edge.id,
          style: { stroke: edge.enabled ? 'var(--green)' : 'var(--faint)', strokeDasharray: '5 5' },
          data: { kind: 'conversation' },
        })),
    ],
    [
      value.dataConnections,
      value.communicationChannels,
      selectedEdge,
      feedbackIds,
      labelOffsets,
      graphMode,
    ],
  );
  function onNodesChange(changes: NodeChangeset<CanvasFlowNode>) {
    const state = store.getState();
    const selectionChanges = changes.getByType('select');
    if (selectionChanges.length) {
      const ids = new Set(state.selected);
      for (const change of selectionChanges) {
        if (change.selected) ids.add(change.id);
        else ids.delete(change.id);
      }
      state.select([...ids]);
    }
    const moves = changes.getByType('position').filter((change) => change.position);
    if (moves.length && !readOnly) {
      let positions = { ...state.value.canvas.nodes };
      for (const change of moves) {
        if (change.type === 'position' && change.position)
          positions = {
            ...positions,
            [change.id]: { ...positions[change.id], ...change.position },
          };
      }
      const next = { ...state.value, canvas: { ...state.value.canvas, nodes: positions } };
      if (state.gesture) state.preview(next);
      else state.edit(next);
    }
  }
  function exportLocal() {
    try {
      const blob = new Blob([serializeLocalSwarm(store.getState().value)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${value.id}-local.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      setError(
        'Correct invalid definition fields before exporting the local graph. Your local edits are preserved.',
      );
    }
  }
  async function action(name: 'publish' | 'draft') {
    store.getState().setLocked(true);
    setWorking(true);
    setError('');
    try {
      if (name === 'publish') {
        await queue.current?.flush();
        if (store.getState().generation !== store.getState().savedGeneration)
          throw new Error('Save or resolve the conflict before publishing.');
      }
      const state = store.getState();
      const resource = await studioApi.action(value.id, name, {
        expectedRevision: state.revision,
        ...(name === 'draft' ? { versionId: value.versionId } : {}),
      });
      store.getState().replace(resource.value, resource.revision);
      await client.invalidateQueries({ queryKey: ['swarms'] });
      await client.invalidateQueries({ queryKey: ['swarm-editor'] });
      if (name === 'draft') navigate(`/studio/${value.id}`);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        queue.current?.pause();
        setStatus('conflict');
      }
      setError(
        cause instanceof ApiError && cause.status === 409
          ? 'This swarm changed in another tab. Local edits are preserved. Export your local graph before reloading.'
          : cause instanceof Error
            ? cause.message
            : 'Action failed.',
      );
      if (cause instanceof ApiError) setServerDiagnostics(cause.diagnostics);
    } finally {
      store.getState().setLocked(false);
      setWorking(false);
    }
  }
  return (
    <div className="studio-editor">
      <div className="studio-toolbar">
        <div className="studio-identity">
          <Link to="/swarms" className="icon-button" aria-label="Swarm library">
            <ArrowLeft size={17} />
          </Link>
          <div>
            {readOnly ? (
              <h1>{value.name}</h1>
            ) : (
              <Input
                aria-label="Swarm name"
                disabled={working}
                value={value.name}
                onChange={(event) =>
                  store.getState().edit((current) => ({ ...current, name: event.target.value }))
                }
              />
            )}
            <span>
              {value.state === 'published'
                ? `Published ${value.versionId}`
                : `Draft · revision ${revision}`}
            </span>
          </div>
        </div>
        <div className="studio-save-state" role="status">
          <i className={`studio-save-dot ${status}`} />
          {readOnly
            ? 'Read only'
            : status === 'saved'
              ? 'Saved locally'
              : status === 'saving'
                ? 'Saving…'
                : status === 'unsaved'
                  ? 'Unsaved changes'
                  : status === 'conflict'
                    ? 'Save conflict'
                    : 'Save failed'}
        </div>
        <div className="agent-actions">
          <Button
            variant="ghost"
            disabled={!canUndo || readOnly || working}
            aria-label="Undo"
            onClick={() => store.getState().undo()}
          >
            <Undo2 size={16} />
          </Button>
          <Button
            variant="ghost"
            disabled={!canRedo || readOnly || working}
            aria-label="Redo"
            onClick={() => store.getState().redo()}
          >
            <Redo2 size={16} />
          </Button>
          <Button variant="secondary" onClick={exportLocal}>
            <Download size={14} />
            Export local JSON
          </Button>
          {readOnly ? (
            <Button
              disabled={working || Boolean(initial.resource.archivedAt)}
              onClick={() => void action('draft')}
            >
              Create new draft
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                disabled={working}
                onClick={() => {
                  if (status === 'error') queue.current?.retry();
                  else void queue.current?.flush();
                }}
              >
                <Save size={14} />
                Save now
              </Button>
              <Button
                disabled={
                  working ||
                  status === 'conflict' ||
                  diagnostics.some((issue) => issue.severity === 'error')
                }
                onClick={() => void action('publish')}
              >
                Publish swarm
              </Button>
            </>
          )}
          {value.state === 'published' ? (
            <Link
              className="button secondary"
              to={`/mission-control?swarmId=${encodeURIComponent(value.id)}&versionId=${encodeURIComponent(value.versionId)}`}
            >
              Open run launcher
            </Link>
          ) : (
            <span className="badge muted-badge">Publish to execute</span>
          )}
        </div>
      </div>
      {error && (
        <div className="studio-error error-banner" role="alert">
          <span>{error}</span>
          {status === 'conflict' && (
            <Button variant="secondary" onClick={() => setReload(true)}>
              Reload saved graph
            </Button>
          )}
        </div>
      )}
      <div className="studio-workspace">
        <aside className="studio-library" aria-label="Node library">
          <div className="studio-panel-title">
            <h2>Build your team</h2>
            <span className="badge">LIBRARY</span>
          </div>
          <div className="studio-library-search">
            <Search size={14} />
            <Input
              aria-label="Search published agents"
              placeholder="Find an agent…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setAgentCursor('');
              }}
            />
          </div>
          <p className="studio-library-label">Published agents</p>
          {library.isPending ? (
            <p role="status" className="agent-help">
              Loading agents…
            </p>
          ) : library.isError ? (
            <p role="alert" className="ui-field-error">
              {library.error.message}
            </p>
          ) : library.data.items.length === 0 ? (
            <div className="studio-library-empty">
              <Bot size={24} />
              <p>No published agents found.</p>
              <Link className="agent-text-link" to="/agents">
                Create and publish an agent
              </Link>
            </div>
          ) : (
            library.data.items.map((resource) => {
              const agent = resource.value;
              if (agent.state !== 'published') return null;
              return (
                <div
                  className="studio-library-agent"
                  key={agent.id}
                  draggable={!readOnly && !working}
                  onDragStart={(event) => {
                    event.dataTransfer.setData(
                      'application/swarm-agent',
                      JSON.stringify({ id: agent.id, versionId: agent.versionId }),
                    );
                    event.dataTransfer.effectAllowed = 'copy';
                  }}
                >
                  <span className="studio-library-avatar">{agent.icon || <Bot size={18} />}</span>
                  <div>
                    <strong>{agent.name}</strong>
                    <span>
                      {agent.runtime.runtimeId} · {agent.inputPorts.length} in /{' '}
                      {agent.outputPorts.length} out
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Add ${agent.name} to canvas`}
                    disabled={readOnly || working}
                    onClick={() => insertAgent(agent)}
                  >
                    <Plus size={15} />
                  </Button>
                </div>
              );
            })
          )}
          <div className="agent-actions">
            {agentCursor && (
              <Button variant="ghost" onClick={() => setAgentCursor('')}>
                First page
              </Button>
            )}
            {library.data?.nextCursor && (
              <Button variant="ghost" onClick={() => setAgentCursor(library.data!.nextCursor!)}>
                Next page
              </Button>
            )}
          </div>
          <p className="studio-library-label">Deterministic controls</p>
          {(
            [
              { kind: 'swarm_input', name: 'Swarm input', Icon: LogIn },
              { kind: 'swarm_output', name: 'Swarm output', Icon: LogOut },
              { kind: 'end', name: 'End', Icon: Flag },
              { kind: 'router', name: 'Router', Icon: Flag },
              { kind: 'join', name: 'Join', Icon: LogIn },
              { kind: 'transform', name: 'Transform', Icon: Focus },
              { kind: 'human_approval', name: 'Human approval', Icon: CheckCircle2 },
            ] as const
          ).map(({ kind, name, Icon }) => (
            <button
              className="studio-control-choice"
              key={kind}
              disabled={readOnly || working}
              draggable={!readOnly && !working}
              onDragStart={(event) => event.dataTransfer.setData('application/swarm-control', kind)}
              onClick={() => {
                store.getState().edit((current) => addControl(current, kind, position()));
                const node = store.getState().value.controlNodes.at(-1);
                if (node) store.getState().select([node.id]);
              }}
            >
              <Icon size={16} />
              {name}
              <Plus size={13} />
            </button>
          ))}

          <p className="agent-help studio-library-future">
            Drag a published agent onto the canvas, or use its add button. Every instance pins an
            immutable version.
          </p>
        </aside>
        <section
          className="studio-canvas"
          aria-label="Swarm canvas"
          onDragOver={(event) => {
            if (!readOnly) {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={(event) => {
            if (readOnly) return;
            event.preventDefault();
            const point = flow.screenToFlowPosition(
              { x: event.clientX, y: event.clientY },
              { snapToGrid: snap },
            );
            const raw = event.dataTransfer.getData('application/swarm-agent');
            const control = event.dataTransfer.getData('application/swarm-control');
            if (raw) {
              try {
                const payload: unknown = JSON.parse(raw);
                if (
                  payload &&
                  typeof payload === 'object' &&
                  'id' in payload &&
                  typeof payload.id === 'string' &&
                  'versionId' in payload &&
                  typeof payload.versionId === 'string'
                ) {
                  const known = library.data?.items.find(
                    (item) =>
                      item.value.id === payload.id && item.value.versionId === payload.versionId,
                  )?.value;
                  if (known?.state === 'published') insertAgent(known, point);
                  else void resolveAgent(payload.id, payload.versionId, point);
                }
              } catch {
                setError('The dragged agent reference is invalid.');
              }
            } else if (
              control === 'end' ||
              control === 'swarm_input' ||
              control === 'swarm_output' ||
              control === 'router' ||
              control === 'join' ||
              control === 'transform' ||
              control === 'human_approval'
            )
              store.getState().edit((current) => addControl(current, control, point));
          }}
        >
          <div className="studio-canvas-tools">
            <label className="studio-mode-select">
              Graph mode
              <select
                className="ui-input"
                aria-label="Graph mode"
                value={graphMode}
                onChange={(event) => {
                  setGraphMode(event.target.value as GraphMode);
                  store.getState().select([]);
                }}
              >
                <option value="data">Data flow</option>
                <option value="communication">Communication</option>
                <option value="combined">Combined</option>
              </select>
            </label>
            <Button variant="secondary" onClick={() => setMatrixOpen(true)}>
              Permissions
            </Button>
            <Button variant="secondary" onClick={() => setPolicyOpen(true)}>
              Swarm policy
            </Button>
            <Button
              variant="secondary"
              disabled={readOnly || working || graphMode === 'communication'}
              onClick={() => {
                setPendingConnection(undefined);
                setMappedOpen(true);
              }}
            >
              Mapped connection
            </Button>
            <Button
              variant="secondary"
              size="icon"
              aria-label="Fit to view"
              onClick={() => void flow.fitView({ padding: 0.2, duration: 150 })}
            >
              <Focus size={16} />
            </Button>
            <Button
              variant="secondary"
              disabled={!selected.length}
              aria-label="Copy selected nodes"
              onClick={() => {
                store.getState().copy();
                setSelectionNotice('Selected nodes copied.');
              }}
            >
              <Copy size={15} />
            </Button>
            <Button
              variant="secondary"
              disabled={readOnly || working || !canPaste}
              onClick={() => store.getState().paste()}
            >
              Paste
            </Button>
            <Button
              variant="secondary"
              disabled={readOnly || working || !selected.length}
              onClick={() => store.getState().duplicate()}
            >
              Duplicate
            </Button>
            <Button
              variant="secondary"
              size="icon"
              disabled={readOnly || working || (!selected.length && !selectedEdge)}
              aria-label="Delete selection"
              onClick={() => store.getState().remove()}
            >
              <Trash2 size={15} />
            </Button>
            <label className="studio-snap">
              <input
                type="checkbox"
                checked={snap}
                onChange={(event) => setSnap(event.target.checked)}
              />
              Snap to grid
            </label>
            <Button
              variant="secondary"
              aria-label="Toggle node inspector"
              aria-pressed={inspectorOpen}
              onClick={() => setInspectorOpen(!inspectorOpen)}
            >
              Inspector
            </Button>
          </div>
          <ReactFlow<CanvasFlowNode>
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onNodeDragStart={() => store.getState().beginGesture()}
            onNodeDragStop={() => store.getState().endGesture()}
            onSelectionChange={({ nodes: selection, edges: edgeSelection }) => {
              const ids = selection.map((node) => node.id);
              const edge = edgeSelection[0]?.id ?? null;
              const current = store.getState();
              if (ids.join('|') !== current.selected.join('|') || edge !== current.selectedEdge)
                current.select(ids, edge);
            }}
            onNodeClick={() => setInspectorOpen(true)}
            onEdgeClick={(_event, edge) => {
              store.getState().select([], edge.id);
              setInspectorOpen(true);
            }}
            onPaneClick={() => store.getState().select([])}
            onMoveEnd={(_event, viewport) => {
              if (!readOnly) store.getState().viewport(viewport);
            }}
            defaultViewport={value.canvas.viewport ?? { x: 45, y: 50, zoom: 0.85 }}
            nodesDraggable={!readOnly && !working}
            nodesConnectable={!readOnly && !working}
            isValidConnection={isValidConnection}
            onConnect={connect}
            connectionMode={ConnectionMode.Strict}
            onConnectEnd={(_event, connectionState) => {
              if (
                connectionState.isValid !== false ||
                !connectionState.fromNode ||
                !connectionState.toNode ||
                !connectionState.fromHandle ||
                !connectionState.toHandle
              )
                return;
              const startsAtOutput = connectionState.fromHandle.type === 'source';
              const attempted = {
                source: startsAtOutput ? connectionState.fromNode.id : connectionState.toNode.id,
                target: startsAtOutput ? connectionState.toNode.id : connectionState.fromNode.id,
                sourceHandle:
                  (startsAtOutput ? connectionState.fromHandle.id : connectionState.toHandle.id) ??
                  null,
                targetHandle:
                  (startsAtOutput ? connectionState.toHandle.id : connectionState.fromHandle.id) ??
                  null,
              };
              if (isCommunicationConnection(attempted)) {
                setError(
                  communicationConnectionProblem(store.getState().value, attempted) ??
                    'Communication is not editable in this graph mode.',
                );
                return;
              }
              const assessment = assessConnection(store.getState().value, agents, attempted);
              setError(
                `${assessment.message}${assessment.status === 'incompatible' ? ' Use Mapped connection to configure a transformation.' : ''}`,
              );
            }}
            edgesReconnectable={false}
            deleteKeyCode={null}
            multiSelectionKeyCode="Shift"
            selectionOnDrag
            snapToGrid={snap}
            snapGrid={[20, 20]}
            minZoom={0.1}
            maxZoom={2}
            fitView={!value.canvas.viewport}
            proOptions={{ hideAttribution: false }}
          >
            <Background gap={20} size={1} />
            <MiniMap pannable zoomable nodeColor="var(--accent)" />
            <Controls showInteractive={false} />
          </ReactFlow>
          {nodes.length === 0 && (
            <div className="studio-canvas-empty">
              <span>
                <Plus size={24} />
              </span>
              <h2>Make room for collaboration.</h2>
              <p>
                Add your first agent from the library.
                <br />
                Each node is an independent, versioned instance.
              </p>
            </div>
          )}
          <div className="studio-canvas-caption">
            {nodes.length} nodes · {edges.length} connections{' '}
            <span>Shift to multi-select · ⌘/Ctrl C / V · Undo / redo</span>
          </div>
          <span className="studio-sr" role="status">
            {selectionNotice}
          </span>
        </section>
        {inspectorOpen && (
          <>
            <div
              className="studio-inspector-resizer"
              role="separator"
              tabIndex={0}
              aria-label="Resize node inspector"
              aria-orientation="vertical"
              aria-valuemin={240}
              aria-valuemax={520}
              aria-valuenow={layout.inspectorWidth}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault();
                  layout.setInspectorWidth(
                    layout.inspectorWidth + (event.key === 'ArrowLeft' ? 20 : -20),
                  );
                }
                if (event.key === 'Home') layout.setInspectorWidth(240);
                if (event.key === 'End') layout.setInspectorWidth(520);
              }}
              onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
              onPointerMove={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  layout.setInspectorWidth(
                    event.currentTarget.parentElement!.getBoundingClientRect().right -
                      event.clientX,
                  );
              }}
              onPointerUp={(event) => event.currentTarget.releasePointerCapture(event.pointerId)}
            >
              <GripVertical size={12} />
            </div>
            <aside
              className="studio-inspector"
              aria-label="Node inspector"
              style={{ width: layout.inspectorWidth }}
            >
              <div className="studio-panel-title">
                <h2>Inspector</h2>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close node inspector"
                  onClick={() => setInspectorOpen(false)}
                >
                  <X size={14} />
                </Button>
              </div>
              <InstanceInspector
                store={store}
                agents={agents}
                readOnly={readOnly || working}
                onAgentResolved={registerAgent}
              />
            </aside>
          </>
        )}
      </div>
      <section className="studio-validation" aria-label="Design validation">
        <div className="studio-validation-heading">
          <h2>
            <CheckCircle2 size={14} />
            Design validation
          </h2>
          <span>
            {diagnostics.filter((item) => item.severity === 'error').length} errors ·{' '}
            {diagnostics.filter((item) => item.severity === 'warning').length} warnings
          </span>
          <Button
            variant="ghost"
            disabled={working}
            onClick={() => {
              const expectedValue = store.getState().value;
              setWorking(true);
              void studioApi
                .validate(expectedValue)
                .then((result) => setServerDiagnostics(result.diagnostics, expectedValue))
                .catch((cause: unknown) =>
                  setError(cause instanceof Error ? cause.message : 'Validation failed.'),
                )
                .finally(() => setWorking(false));
            }}
          >
            Validate saved contracts
          </Button>
        </div>
        {[
          ...diagnostics,
          ...serverDiagnostics.filter(
            (issue) =>
              !diagnostics.some((local) => local.code === issue.code && local.path === issue.path),
          ),
        ].map((issue, index) => (
          <button
            key={index}
            className={`studio-validation-item ${issue.severity}`}
            onClick={() => {
              const target = diagnosticSelection(store.getState().value, issue);
              setGraphMode('combined');
              store.getState().select(target.edge ? [] : target.nodes, target.edge);
              setInspectorOpen(true);
              if (target.nodes.length)
                void flow.fitView({
                  nodes: target.nodes.map((id) => ({ id })),
                  maxZoom: 1,
                  duration: 150,
                });
            }}
          >
            <span>{issue.severity}</span>
            {issue.message}
            <code>{issue.path}</code>
          </button>
        ))}
        {diagnostics.length === 0 && serverDiagnostics.length === 0 && (
          <p>
            No design issues detected. Execution arrives in a later milestone. Every actual delivery
            must validate its payload against the configured schemas.
          </p>
        )}
      </section>
      {mappedOpen && (
        <MappedConnectionDialog
          key={pendingConnection ? JSON.stringify(pendingConnection) : 'manual'}
          store={store}
          agents={agents}
          open={mappedOpen}
          onOpenChange={setMappedOpen}
          initialEndpoints={pendingConnection}
        />
      )}
      <Dialog.Root open={matrixOpen} onOpenChange={setMatrixOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="ui-dialog-overlay" />
          <Dialog.Content className="ui-dialog studio-permissions-dialog">
            <Dialog.Title>Communication permissions</Dialog.Title>
            <Dialog.Description>
              Rows send to columns. Missing and disabled channels deny messages. Data connections do
              not grant conversation permission.
            </Dialog.Description>
            <CommunicationMatrix
              store={store}
              agents={agents}
              readOnly={readOnly || working}
              onSelectChannel={(id) => {
                store.getState().select([], id);
                setGraphMode('communication');
                setInspectorOpen(true);
                setMatrixOpen(false);
              }}
            />
            <Dialog.Close asChild>
              <Button variant="secondary">Close permissions</Button>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={policyOpen} onOpenChange={setPolicyOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="ui-dialog-overlay" />
          <Dialog.Content className="ui-dialog studio-policy-dialog">
            <Dialog.Title>Swarm execution policy</Dialog.Title>
            <Dialog.Description>
              Finite budgets and completion policies keep feedback graphs bounded.
            </Dialog.Description>
            <SwarmPolicyEditor store={store} readOnly={readOnly || working} />
            <div className="ui-dialog-actions">
              <Dialog.Close asChild>
                <Button variant="secondary">Close policy</Button>
              </Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <ConfirmDialog
        open={reload}
        onOpenChange={setReload}
        title="Reload the saved graph?"
        description="This discards local unsaved changes. Export the local graph first if you need to preserve your work."
        confirmLabel="Discard local edits and reload"
        destructive
        onConfirm={async () => {
          const result = await client.fetchQuery({
            queryKey: ['swarm-editor', value.id, undefined],
            queryFn: () =>
              apiRequest(
                `/api/swarms/${encodeURIComponent(value.id)}/editor`,
                SwarmEditorResponseSchema,
              ),
          });
          store.getState().replace(result.resource.value, result.resource.revision);
          setAgents(result.agents);
          setServerDiagnostics(result.diagnostics);
          setError('');
          setStatus('saved');
          queue.current?.retry();
        }}
      />
      <ConfirmDialog
        open={Boolean(pendingNavigation)}
        onOpenChange={(open) => {
          if (!open) setPendingNavigation(undefined);
        }}
        title="Leave unsaved graph changes?"
        description="Autosave has not completed. Stay here to save or export your graph before leaving."
        confirmLabel="Discard changes and leave"
        destructive
        onConfirm={() => {
          if (pendingNavigation) navigate(pendingNavigation);
        }}
      />
    </div>
  );
}
