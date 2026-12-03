import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useStore } from 'zustand';
import {
  DataConnectionSchema,
  type DataConnection,
  type Mapping,
  type PublishedAgentDefinition,
} from '@swarm-studio/domain';
import { Button } from '../../../components/ui/index.js';
import { CheckField, SelectField } from '../../agents/fields.js';
import { ConditionEditor, MappingEditor } from './DeclarativeEditors.js';
import {
  assessConnection,
  canCreateConnection,
  makeDataConnection,
  resolvedNodePorts,
  type ConnectionEndpoints,
  type ConnectionAssessment,
} from '../connections.js';
import type { StudioStore } from '../store.js';

function CompatibilityNotice({ status, message }: { status: string; message: string }) {
  return (
    <p
      className={`studio-compatibility ${status}`}
      role={status === 'incompatible' || status === 'invalid' ? 'alert' : undefined}
    >
      <strong>
        {status === 'compatible'
          ? 'Compatible'
          : status === 'unknown'
            ? 'Runtime validation required'
            : status === 'invalid'
              ? 'Invalid endpoints'
              : 'Incompatible'}
      </strong>
      {message}
    </p>
  );
}
export function ConnectionEditor({
  store,
  edge,
  agents,
  readOnly,
}: {
  store: StudioStore;
  edge: DataConnection;
  agents: PublishedAgentDefinition[];
  readOnly: boolean;
}) {
  const value = useStore(store, (state) => state.value);
  const assessment = assessConnection(
    value,
    agents,
    {
      source: edge.source.nodeId,
      target: edge.target.nodeId,
      sourceHandle: edge.source.portId,
      targetHandle: edge.target.portId,
    },
    edge.mapping,
    edge.id,
  );
  const nodes = resolvedNodePorts(value, agents);
  const source = nodes.find((node) => node.id === edge.source.nodeId),
    target = nodes.find((node) => node.id === edge.target.nodeId);
  const [error, setError] = useState('');
  function update(patch: Partial<DataConnection>) {
    const result = DataConnectionSchema.safeParse({ ...edge, ...patch });
    if (!result.success) {
      setError('Correct the connection configuration before applying it.');
      return;
    }
    setError('');
    store.getState().edit((current) => ({
      ...current,
      dataConnections: current.dataConnections.map((item) =>
        item.id === edge.id ? result.data : item,
      ),
    }));
  }
  return (
    <div className="studio-inspector-content">
      <p className="eyebrow">Typed data connection</p>
      <h3>
        {source?.name ?? edge.source.nodeId} → {target?.name ?? edge.target.nodeId}
      </h3>
      <p className="agent-help">
        {assessment.sourcePort?.name ?? edge.source.portId} →{' '}
        {assessment.targetPort?.name ?? edge.target.portId}
      </p>
      <code className="studio-id">{edge.id}</code>
      <CompatibilityNotice status={assessment.status} message={assessment.message} />
      <fieldset disabled={readOnly} className="studio-inspector-fields">
        <CheckField
          label="Connection enabled"
          checked={edge.enabled}
          onChange={(enabled) => update({ enabled })}
        />
        <SelectField
          label="Delivery condition"
          value={edge.delivery}
          options={['on_output', 'on_completion']}
          onChange={(delivery) => update({ delivery: delivery as DataConnection['delivery'] })}
        />
        <SelectField
          label="Target activation"
          value={edge.activation}
          options={['none', 'when_ready', 'immediate']}
          onChange={(activation) =>
            update({ activation: activation as DataConnection['activation'] })
          }
        />
        <SelectField
          label="Correlation behavior"
          value={edge.correlation}
          options={['preserve', 'new']}
          onChange={(correlation) =>
            update({ correlation: correlation as DataConnection['correlation'] })
          }
        />
        <SelectField
          label="Queue strategy"
          value={edge.queue}
          options={['fifo', 'latest']}
          onChange={(queue) => update({ queue: queue as DataConnection['queue'] })}
        />
        <CheckField
          label="Required input semantics"
          checked={edge.required}
          onChange={(required) => update({ required })}
        />
        <SelectField
          label="Payload validation policy"
          value={edge.validationMode}
          options={[
            { value: 'static', label: 'Static compatibility required (or explicit mapping)' },
            { value: 'dynamic', label: 'Accept dynamic validation with warning' },
          ]}
          onChange={(validationMode) =>
            update({ validationMode: validationMode as 'static' | 'dynamic' })
          }
        />
        <p className="agent-help">
          Dynamic validation accepts unknown static compatibility. It never overrides a known type
          conflict. Actual payloads must be validated before delivery.
        </p>
        <CheckField
          label="Use a delivery condition"
          checked={Boolean(edge.condition)}
          onChange={(enabled) => {
            if (enabled) update({ condition: { op: 'exists', path: '' } });
            else {
              const next = { ...edge };
              delete next.condition;
              store.getState().edit((current) => ({
                ...current,
                dataConnections: current.dataConnections.map((item) =>
                  item.id === edge.id ? next : item,
                ),
              }));
            }
          }}
        />
        {edge.condition && (
          <ConditionEditor
            value={edge.condition}
            onChange={(condition) => update({ condition })}
            disabled={readOnly}
          />
        )}
        <MappingEditor
          value={edge.mapping}
          onChange={(mapping) => update({ mapping })}
          disabled={readOnly}
        />
        <Button variant="danger" onClick={() => store.getState().remove()}>
          Remove data connection
        </Button>
      </fieldset>
      {error && (
        <p className="ui-field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
export function MappedConnectionDialog({
  store,
  agents,
  open,
  onOpenChange,
  initialEndpoints,
}: {
  store: StudioStore;
  agents: PublishedAgentDefinition[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialEndpoints?: ConnectionEndpoints | undefined;
}) {
  const value = useStore(store, (state) => state.value);
  const nodes = useMemo(() => resolvedNodePorts(value, agents), [value, agents]);
  const [source, setSource] = useState(
    initialEndpoints
      ? JSON.stringify([initialEndpoints.source, initialEndpoints.sourceHandle])
      : '',
  );
  const [target, setTarget] = useState(
    initialEndpoints
      ? JSON.stringify([initialEndpoints.target, initialEndpoints.targetHandle])
      : '',
  );
  const [mapping, setMapping] = useState<Mapping>({ kind: 'identity' });
  const [dynamic, setDynamic] = useState(false);
  const [error, setError] = useState('');
  function endpoints(): ConnectionEndpoints | null {
    try {
      const from: unknown = JSON.parse(source),
        to: unknown = JSON.parse(target);
      if (
        !Array.isArray(from) ||
        !Array.isArray(to) ||
        typeof from[0] !== 'string' ||
        typeof from[1] !== 'string' ||
        typeof to[0] !== 'string' ||
        typeof to[1] !== 'string'
      )
        return null;
      return { source: from[0], sourceHandle: from[1], target: to[0], targetHandle: to[1] };
    } catch {
      return null;
    }
  }
  const selected = endpoints();
  const assessment: ConnectionAssessment = selected
    ? assessConnection(value, agents, selected, mapping)
    : {
        status: 'invalid',
        message: 'Choose an output and an input to inspect their compatibility.',
      };
  const allowed = Boolean(
    selected && canCreateConnection(assessment, mapping, dynamic ? 'dynamic' : 'static'),
  );
  function create() {
    if (!selected) return;
    const state = store.getState();
    if (state.locked || state.value.state === 'published') return;
    const current = assessConnection(state.value, agents, selected, mapping);
    if (!canCreateConnection(current, mapping, dynamic ? 'dynamic' : 'static')) {
      setError(current.message);
      return;
    }
    const edge = makeDataConnection(selected, mapping, dynamic ? 'dynamic' : 'static');
    state.edit((value) => ({ ...value, dataConnections: [...value.dataConnections, edge] }));
    state.select([], edge.id);
    onOpenChange(false);
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="ui-dialog-overlay" />
        <Dialog.Content className="ui-dialog studio-mapped-dialog">
          <Dialog.Title>Connect typed ports</Dialog.Title>
          <Dialog.Description>
            Choose endpoints and a safe mapping. Data flow grants no conversation permission.
          </Dialog.Description>
          <div className="studio-mapped-fields">
            <SelectField
              label="Source output port"
              value={source}
              options={[
                { value: '', label: 'Choose an output…' },
                ...nodes.flatMap((node) =>
                  node.outputs.map((port) => ({
                    value: JSON.stringify([node.id, port.id]),
                    label: `${node.name} [${node.id.slice(-8)}] · ${port.name}`,
                  })),
                ),
              ]}
              onChange={setSource}
            />
            <SelectField
              label="Target input port"
              value={target}
              options={[
                { value: '', label: 'Choose an input…' },
                ...nodes.flatMap((node) =>
                  node.inputs.map((port) => ({
                    value: JSON.stringify([node.id, port.id]),
                    label: `${node.name} [${node.id.slice(-8)}] · ${port.name}`,
                  })),
                ),
              ]}
              onChange={setTarget}
            />
            <MappingEditor value={mapping} onChange={setMapping} />
            <CompatibilityNotice status={assessment.status} message={assessment.message} />
            {assessment.status === 'unknown' && (
              <CheckField
                label="I accept dynamic payload validation for unknown compatibility"
                checked={dynamic}
                onChange={setDynamic}
              />
            )}
            <p className="agent-help">
              Conditions and runtime payload checks remain deterministic. No JavaScript expressions
              or shell commands are evaluated.
            </p>
            {error && (
              <p role="alert" className="ui-field-error">
                {error}
              </p>
            )}
          </div>
          <div className="ui-dialog-actions">
            <Dialog.Close asChild>
              <Button variant="secondary">Cancel</Button>
            </Dialog.Close>
            <Button disabled={!allowed} onClick={create}>
              Create data connection
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
