import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from 'zustand';
import { ArrowUpRight, RotateCcw } from 'lucide-react';
import {
  JsonObjectSchema,
  type AgentInstance,
  type PublishedAgentDefinition,
} from '@swarm-studio/domain';
import { validateSwarmDesign } from '@swarm-studio/shared/swarm-api';
import { Button, ConfirmDialog } from '../../../components/ui/index.js';
import { TextField, SelectField, NumberField } from '../../agents/fields.js';
import { ControlEditor } from './ControlEditor.js';
import { ConnectionEditor } from './ConnectionEditor.js';
import { useUpgradeVersions } from '../api.js';
import { updateInstance, upgradeProblems } from '../graph.js';
import type { StudioStore } from '../store.js';

export function InstanceInspector({
  store,
  agents,
  readOnly,
  onAgentResolved,
}: {
  store: StudioStore;
  agents: PublishedAgentDefinition[];
  readOnly: boolean;
  onAgentResolved: (agent: PublishedAgentDefinition) => void;
}) {
  const value = useStore(store, (state) => state.value);
  const selected = useStore(store, (state) => state.selected);
  const edgeId = useStore(store, (state) => state.selectedEdge);
  const instance = value.agentNodes.find((node) => node.id === selected[0]);
  const control = value.controlNodes.find((node) => node.id === selected[0]);
  const edge = value.dataConnections.find((item) => item.id === edgeId);
  const channel = value.communicationChannels.find((item) => item.id === edgeId);
  if (edge)
    return (
      <ConnectionEditor
        key={edge.id}
        store={store}
        edge={edge}
        agents={agents}
        readOnly={readOnly}
      />
    );
  if (channel)
    return (
      <div className="studio-inspector-content">
        <p className="eyebrow">Conversation permission</p>
        <h3>Directional agent communication</h3>
        <p className="agent-help">
          These permissions are separate from data flow. Configuration arrives in SWARM-008.
        </p>
        <pre className="studio-inspector-json">{JSON.stringify(channel, null, 2)}</pre>
        {!readOnly && (
          <Button variant="danger" onClick={() => store.getState().remove()}>
            Remove conversation permission
          </Button>
        )}
      </div>
    );
  if (selected.length > 1)
    return (
      <div className="studio-inspector-content">
        <h3>{selected.length} nodes selected</h3>
        <p className="agent-help">
          Move the selection together, duplicate, copy or remove it using the canvas toolbar.
        </p>
      </div>
    );
  if (instance) {
    const agent = agents.find(
      (item) =>
        item.id === instance.definition.definitionId &&
        item.versionId === instance.definition.versionId,
    );
    return (
      <AgentInstanceEditor
        key={instance.id}
        store={store}
        instance={instance}
        agent={agent}
        agents={agents}
        readOnly={readOnly}
        onAgentResolved={onAgentResolved}
      />
    );
  }
  if (control)
    return <ControlEditor key={control.id} store={store} control={control} readOnly={readOnly} />;
  return (
    <div className="studio-inspector-empty">
      <RotateCcw size={26} />
      <h3>A closer look</h3>
      <p>
        Select a node to edit its instance configuration, or select an imported connection to
        inspect it.
      </p>
    </div>
  );
}
function AgentInstanceEditor({
  store,
  instance,
  agent,
  agents,
  readOnly,
  onAgentResolved,
}: {
  store: StudioStore;
  instance: AgentInstance;
  agent: PublishedAgentDefinition | undefined;
  agents: PublishedAgentDefinition[];
  readOnly: boolean;
  onAgentResolved: (agent: PublishedAgentDefinition) => void;
}) {
  const [cursor, setCursor] = useState('');
  const versions = useUpgradeVersions(instance.definition.definitionId, cursor);
  const [upgradeId, setUpgradeId] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [defaults, setDefaults] = useState<string>();
  const update = (patch: Partial<AgentInstance['overrides']>) =>
    store
      .getState()
      .edit((value) => updateInstance(value, instance.id, { ...instance.overrides, ...patch }));
  const next = versions.data?.items.find((item) => item.versionId === upgradeId);
  const issues = next ? upgradeProblems(store.getState().value, instance, next) : [];
  function upgrade() {
    if (!next) return;
    const value = store.getState().value;
    const candidate = {
      ...value,
      agentNodes: value.agentNodes.map((node) =>
        node.id === instance.id
          ? { ...node, definition: { definitionId: next.id, versionId: next.versionId } }
          : node,
      ),
    };
    const errors = validateSwarmDesign(candidate, [
      ...agents.filter((item) => !(item.id === next.id && item.versionId === next.versionId)),
      next,
    ]).filter(
      (issue) =>
        issue.severity === 'error' &&
        (issue.nodeId === instance.id || issue.path.includes(instance.id)),
    );
    if (errors.length) {
      setError(errors.map((issue) => issue.message).join(' '));
      return;
    }
    onAgentResolved(next);
    store.getState().edit(candidate);
    setError('');
    setConfirm(false);
    setUpgradeId('');
  }
  return (
    <div className="studio-inspector-content">
      <p className="eyebrow">Agent instance</p>
      <h3>{agent?.name ?? 'Unresolved definition'}</h3>
      <p className="agent-help">Changes apply to this node only.</p>
      <code className="studio-id">{instance.id}</code>
      <fieldset disabled={readOnly} className="studio-inspector-fields">
        <TextField
          label="Instance name"
          value={instance.overrides.name ?? ''}
          placeholder={agent?.name ?? 'Use definition name'}
          onChange={(name) => {
            const overrides = { ...instance.overrides };
            if (name) overrides.name = name;
            else delete overrides.name;
            store.getState().edit((value) => updateInstance(value, instance.id, overrides));
          }}
        />
        <TextField
          label="Additional instructions"
          multiline
          value={instance.overrides.instructionsAppend ?? ''}
          onChange={(instructionsAppend) => update({ instructionsAppend })}
        />
        <TextField
          label="Input defaults (JSON by port ID)"
          multiline
          value={defaults ?? JSON.stringify(instance.overrides.inputDefaults ?? {}, null, 2)}
          onChange={(raw) => {
            setDefaults(raw);
            try {
              const parsed = JsonObjectSchema.parse(JSON.parse(raw));
              update({ inputDefaults: parsed });
              setError('');
            } catch {
              setError(
                'Input defaults must be a JSON object. Invalid text stays in this inspector and is not applied.',
              );
            }
          }}
        />
        <h4>Reduced execution limits</h4>
        <p className="agent-help">
          Blank values inherit the published definition. Overrides can only reduce limits.
        </p>
        {agent &&
          (
            [
              'maxTurns',
              'maxMessages',
              'maxToolCalls',
              'maxRevisions',
              'maxDurationMs',
              'maxConcurrency',
              'maxTokens',
              'maxCostUsd',
            ] as const
          ).map((key) => (
            <NumberField
              key={key}
              label={`${key} override`}
              nullable
              value={instance.overrides.limits?.[key] ?? null}
              onChange={(number) => {
                const limits = { ...instance.overrides.limits };
                if (number === null) delete limits[key];
                else limits[key] = number;
                update({ limits });
              }}
            />
          ))}
      </fieldset>
      {error && (
        <p className="ui-field-error" role="alert">
          {error}
        </p>
      )}
      <div className="studio-reference">
        <p>Definition version</p>
        <code>{instance.definition.versionId}</code>
        <Link
          className="agent-text-link"
          to={`/agents/${instance.definition.definitionId}/versions/${instance.definition.versionId}`}
        >
          Open Agent Builder <ArrowUpRight size={13} />
        </Link>
      </div>
      <fieldset disabled={readOnly} className="studio-inspector-fields">
        <h4>Explicit version upgrade</h4>
        <p className="agent-help">
          Existing instances keep their pinned version. Choose a publication to inspect before
          changing this node.
        </p>
        {versions.isError ? (
          <p role="alert">{versions.error.message}</p>
        ) : (
          <>
            <SelectField
              label="Upgrade to published version"
              value={upgradeId}
              options={[
                { value: '', label: 'Choose a version…' },
                ...(versions.data?.items ?? []).map((item) => ({
                  value: item.versionId,
                  label: `${item.versionId}${item.versionId === instance.definition.versionId ? ' (current)' : ''}`,
                })),
              ]}
              onChange={setUpgradeId}
            />
            {cursor && (
              <Button variant="ghost" onClick={() => setCursor('')}>
                First versions page
              </Button>
            )}
            {versions.data?.nextCursor && (
              <Button
                variant="ghost"
                onClick={() => {
                  setUpgradeId('');
                  setCursor(versions.data!.nextCursor!);
                }}
              >
                Next versions page
              </Button>
            )}
            {next && (
              <p className="agent-help">
                {next.inputPorts.length} inputs · {next.outputPorts.length} outputs ·{' '}
                {next.runtime.runtimeId}
              </p>
            )}
            {issues.map((issue) => (
              <p key={issue} className="ui-field-error">
                {issue}
              </p>
            ))}
            <Button
              variant="secondary"
              disabled={
                !next || next.versionId === instance.definition.versionId || issues.length > 0
              }
              onClick={() => setConfirm(true)}
            >
              Review and upgrade instance
            </Button>
          </>
        )}
      </fieldset>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Upgrade this instance?"
        description="This changes the pinned agent version for this node only. Its existing overrides and compatible connections are preserved. You can undo the change."
        confirmLabel="Upgrade instance"
        onConfirm={upgrade}
      />
    </div>
  );
}
