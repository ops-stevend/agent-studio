import { useStore } from 'zustand';
import { z } from 'zod';
import {
  SwarmExecutionPolicySchema,
  ExposedInputSchema,
  ExposedOutputSchema,
  type PublishedAgentDefinition,
} from '@swarm-studio/domain';
import { SelectField, NumberField, TextField } from '../../agents/fields.js';
import { DeclarationEditor } from './DeclarativeEditors.js';
import type { StudioStore } from '../store.js';
export function SwarmPolicyEditor({
  store,
  readOnly,
}: {
  store: StudioStore;
  readOnly: boolean;
  agents?: PublishedAgentDefinition[];
}) {
  const value = useStore(store, (state) => state.value);
  const policy = value.executionPolicy;
  return (
    <fieldset disabled={readOnly} className="studio-inspector-fields">
      <h3>Swarm policy and public interface</h3>
      <TextField
        label="Swarm description"
        value={value.description}
        onChange={(description) =>
          store.getState().edit((current) => ({ ...current, description }))
        }
        multiline
      />
      <SelectField
        label="Completion condition"
        value={policy.completion}
        options={['all_terminal', 'end_node', 'outputs_ready']}
        onChange={(completion) =>
          store.getState().edit((current) => ({
            ...current,
            executionPolicy: {
              ...current.executionPolicy,
              completion: completion as typeof policy.completion,
            },
          }))
        }
      />
      <NumberField
        label="Maximum node activations"
        value={policy.maxNodeActivations}
        onChange={(maxNodeActivations) =>
          store.getState().edit((current) => ({
            ...current,
            executionPolicy: {
              ...current.executionPolicy,
              maxNodeActivations: maxNodeActivations ?? 0,
            },
          }))
        }
      />
      <NumberField
        label="Maximum run duration (ms)"
        value={policy.limits.maxDurationMs}
        onChange={(maxDurationMs) =>
          store.getState().edit((current) => ({
            ...current,
            executionPolicy: {
              ...current.executionPolicy,
              limits: { ...current.executionPolicy.limits, maxDurationMs: maxDurationMs ?? 0 },
            },
          }))
        }
      />
      <p className="agent-help">
        Finite limits bound feedback cycles. Reaching a limit is exhaustion, not successful
        completion. Structural paths cannot prove a model’s future behavior.
      </p>
      <DeclarationEditor
        label="Execution policy (JSON)"
        value={policy}
        schema={SwarmExecutionPolicySchema}
        onChange={(executionPolicy) =>
          store.getState().edit((current) => ({ ...current, executionPolicy }))
        }
      />
      <p className="agent-help">
        Public bindings use named typed port definitions and stable nodeId/portId addresses. Input
        bindings have targets; output bindings have a source. These are distinct from conversation
        permissions.
      </p>
      <DeclarationEditor
        label="Exposed swarm inputs (JSON)"
        value={value.inputs}
        schema={z.array(ExposedInputSchema)}
        onChange={(inputs) => store.getState().edit((current) => ({ ...current, inputs }))}
      />
      <DeclarationEditor
        label="Exposed swarm outputs (JSON)"
        value={value.outputs}
        schema={z.array(ExposedOutputSchema)}
        onChange={(outputs) => store.getState().edit((current) => ({ ...current, outputs }))}
      />
    </fieldset>
  );
}
