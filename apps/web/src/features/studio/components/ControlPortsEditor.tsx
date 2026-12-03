import { useState } from 'react';
import { useStore } from 'zustand';
import { JsonSchemaSchema, type ControlNode, type PortDefinition } from '@swarm-studio/domain';
import { Button, ConfirmDialog } from '../../../components/ui/index.js';
import { TextField, CheckField, SelectField } from '../../agents/fields.js';
import { newPort } from '../../agents/form.js';
import { DeclarationEditor } from './DeclarativeEditors.js';
import type { StudioStore } from '../store.js';

export function ControlPortsEditor({
  store,
  control,
  readOnly,
}: {
  store: StudioStore;
  control: ControlNode;
  readOnly: boolean;
}) {
  const value = useStore(store, (state) => state.value);
  const [removing, setRemoving] = useState<PortDefinition>();
  const update = (direction: 'input' | 'output', ports: PortDefinition[]) =>
    store.getState().edit((current) => ({
      ...current,
      controlNodes: current.controlNodes.map((node) =>
        node.id === control.id
          ? { ...node, [direction === 'input' ? 'inputPorts' : 'outputPorts']: ports }
          : node,
      ),
    }));
  const affected = removing
    ? value.dataConnections.filter(
        (edge) =>
          (edge.source.nodeId === control.id && edge.source.portId === removing.id) ||
          (edge.target.nodeId === control.id && edge.target.portId === removing.id),
      ).length
    : 0;
  return (
    <>
      <fieldset disabled={readOnly} className="studio-inspector-fields">
        {(['input', 'output'] as const).map((direction) => {
          const ports = direction === 'input' ? control.inputPorts : control.outputPorts;
          return (
            <section key={direction}>
              <h4>{direction === 'input' ? 'Input ports' : 'Output ports'}</h4>
              {ports.map((port, index) => {
                const patch = (changes: Partial<PortDefinition>) =>
                  update(
                    direction,
                    ports.map((item) => (item.id === port.id ? { ...item, ...changes } : item)),
                  );
                return (
                  <div key={port.id} className="studio-control-port">
                    <code>{port.id}</code>
                    <TextField
                      label={`${direction === 'input' ? 'Input' : 'Output'} port name`}
                      value={port.name}
                      onChange={(name) => patch({ name })}
                    />
                    <TextField
                      label={`${port.name} description`}
                      value={port.description}
                      onChange={(description) => patch({ description })}
                    />
                    <DeclarationEditor
                      label={`${port.name} schema (JSON)`}
                      value={port.schema}
                      schema={JsonSchemaSchema}
                      onChange={(schema) => patch({ schema })}
                    />
                    <CheckField
                      label={`${port.name} required`}
                      checked={port.required}
                      onChange={(required) => patch({ required })}
                    />
                    <SelectField
                      label={`${port.name} cardinality`}
                      value={port.cardinality}
                      options={['one', 'many']}
                      onChange={(cardinality) =>
                        patch({ cardinality: cardinality as PortDefinition['cardinality'] })
                      }
                    />
                    <SelectField
                      label={`${port.name} sensitivity`}
                      value={port.sensitivity}
                      options={['public', 'internal', 'confidential', 'restricted']}
                      onChange={(sensitivity) =>
                        patch({ sensitivity: sensitivity as PortDefinition['sensitivity'] })
                      }
                    />
                    <Button
                      variant="ghost"
                      disabled={index === 0}
                      onClick={() => {
                        const next = [...ports];
                        [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
                        update(direction, next);
                      }}
                    >
                      Move {port.name} up
                    </Button>
                    <Button variant="danger" onClick={() => setRemoving(port)}>
                      Remove {port.name}
                    </Button>
                  </div>
                );
              })}
              <Button
                variant="secondary"
                onClick={() => update(direction, [...ports, newPort(direction, ports)])}
              >
                Add control {direction}
              </Button>
            </section>
          );
        })}
      </fieldset>
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open) setRemoving(undefined);
        }}
        title="Remove this port and its references?"
        description={`${affected} data connections will be removed. Related router routes and exposed bindings will also be removed. Review any remaining validation issues before publishing.`}
        confirmLabel="Remove port and references"
        destructive
        onConfirm={() => {
          if (!removing) return;
          const port = removing;
          store.getState().edit((current) => ({
            ...current,
            controlNodes: current.controlNodes.map((node) => {
              if (node.id !== control.id) return node;
              const next = {
                ...node,
                inputPorts: node.inputPorts.filter((item) => item.id !== port.id),
                outputPorts: node.outputPorts.filter((item) => item.id !== port.id),
              };
              if (next.kind === 'router') {
                next.routes = next.routes.filter((route) => route.outputPortId !== port.id);
                if (next.fallbackPortId === port.id) delete next.fallbackPortId;
              }
              return next;
            }),
            dataConnections: current.dataConnections.filter(
              (edge) =>
                !(
                  (edge.source.nodeId === control.id && edge.source.portId === port.id) ||
                  (edge.target.nodeId === control.id && edge.target.portId === port.id)
                ),
            ),
            inputs: current.inputs
              .map((binding) => ({
                ...binding,
                targets: binding.targets.filter(
                  (target) => !(target.nodeId === control.id && target.portId === port.id),
                ),
              }))
              .filter((binding) => binding.targets.length > 0),
            outputs: current.outputs.filter(
              (binding) =>
                !(binding.source.nodeId === control.id && binding.source.portId === port.id),
            ),
          }));
          setRemoving(undefined);
        }}
      />
    </>
  );
}
