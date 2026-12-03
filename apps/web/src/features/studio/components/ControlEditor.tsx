import { z } from 'zod';
import { ConditionSchema, type ControlNode } from '@swarm-studio/domain';
import { TextField, SelectField, NumberField } from '../../agents/fields.js';
import { ControlPortsEditor } from './ControlPortsEditor.js';
import { DeclarationEditor, MappingEditor } from './DeclarativeEditors.js';
import type { StudioStore } from '../store.js';

export function ControlEditor({
  store,
  control,
  readOnly,
}: {
  store: StudioStore;
  control: ControlNode;
  readOnly: boolean;
}) {
  const change = (patch: Partial<ControlNode>) =>
    store.getState().edit((current) => ({
      ...current,
      controlNodes: current.controlNodes.map((node) =>
        node.id === control.id ? ({ ...node, ...patch } as ControlNode) : node,
      ),
    }));
  return (
    <div className="studio-inspector-content">
      <p className="eyebrow">Deterministic control</p>
      <h3>{control.kind.replaceAll('_', ' ')}</h3>
      <fieldset disabled={readOnly} className="studio-inspector-fields">
        <TextField
          label="Control name"
          value={control.name}
          onChange={(name) => change({ name })}
        />
        {control.kind === 'end' && (
          <SelectField
            label="End outcome"
            value={control.outcome}
            options={['completed', 'failed', 'cancelled']}
            onChange={(outcome) =>
              change({ outcome: outcome as 'completed' | 'failed' | 'cancelled' })
            }
          />
        )}
        {control.kind === 'router' && (
          <>
            <p className="agent-help">
              Routes are ordered. The first matching condition wins; otherwise the fallback is
              selected. Output IDs must match this router’s ports.
            </p>
            <DeclarationEditor
              label="Router routes (JSON)"
              value={control.routes}
              schema={z
                .array(
                  z.strictObject({ outputPortId: z.string().min(1), condition: ConditionSchema }),
                )
                .min(1)}
              onChange={(routes) => change({ routes })}
            />
            <SelectField
              label="Router fallback"
              value={control.fallbackPortId ?? ''}
              options={[
                { value: '', label: 'No fallback' },
                ...control.outputPorts.map((port) => ({ value: port.id, label: port.name })),
              ]}
              onChange={(fallbackPortId) =>
                store.getState().edit((current) => ({
                  ...current,
                  controlNodes: current.controlNodes.map((node) => {
                    if (node.id !== control.id || node.kind !== 'router') return node;
                    const next = { ...node };
                    if (fallbackPortId) next.fallbackPortId = fallbackPortId;
                    else delete next.fallbackPortId;
                    return next;
                  }),
                }))
              }
            />
          </>
        )}
        {control.kind === 'join' && (
          <>
            <p className="agent-help">
              Required inputs must belong to the same run, node and correlation group. Payload
              arrays do not imply multiple deliveries.
            </p>
            <NumberField
              label="Join timeout (ms)"
              value={control.timeoutMs}
              onChange={(timeoutMs) => change({ timeoutMs: timeoutMs ?? 0 })}
            />
            <SelectField
              label="Join timeout outcome"
              value={control.onTimeout}
              options={['fail', 'emit_partial']}
              onChange={(onTimeout) => change({ onTimeout: onTimeout as 'fail' | 'emit_partial' })}
            />
          </>
        )}
        {control.kind === 'transform' && (
          <MappingEditor value={control.mapping} onChange={(mapping) => change({ mapping })} />
        )}
        {control.kind === 'human_approval' && (
          <>
            <TextField
              label="Approval prompt"
              multiline
              value={control.prompt}
              onChange={(prompt) => change({ prompt })}
            />
            <NumberField
              label="Approval timeout (ms)"
              value={control.timeoutMs}
              onChange={(timeoutMs) => change({ timeoutMs: timeoutMs ?? 0 })}
            />
            <SelectField
              label="Approval timeout outcome"
              value={control.onTimeout}
              options={['reject', 'fail']}
              onChange={(onTimeout) => change({ onTimeout: onTimeout as 'reject' | 'fail' })}
            />
            <p className="agent-help">
              This configures the approval control. Execution and human decisions require the later
              engine and approval milestones.
            </p>
          </>
        )}
      </fieldset>
      <ControlPortsEditor store={store} control={control} readOnly={readOnly} />
      {(control.kind === 'swarm_input' || control.kind === 'swarm_output') && (
        <p className="agent-help">
          Configure the public swarm input/output bindings in Swarm policy. Port IDs above remain
          stable when renamed.
        </p>
      )}
    </div>
  );
}
