// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ControlNodeSchema, type SwarmDefinition } from '@swarm-studio/domain';
import { addControl, emptySwarm } from '../src/features/studio/graph.js';
import { createStudioStore } from '../src/features/studio/store.js';
import { ControlEditor } from '../src/features/studio/components/ControlEditor.js';
import { MappingEditor } from '../src/features/studio/components/DeclarativeEditors.js';
import { SwarmPolicyEditor } from '../src/features/studio/components/SwarmPolicyEditor.js';

afterEach(cleanup);
describe('deterministic control authoring', () => {
  it('creates domain-valid defaults for all seven controls with independent stable ports', () => {
    let value: SwarmDefinition = emptySwarm();
    for (const kind of [
      'swarm_input',
      'swarm_output',
      'router',
      'join',
      'transform',
      'human_approval',
      'end',
    ] as const)
      value = addControl(value, kind, { x: 10, y: 20 });
    for (const control of value.controlNodes)
      expect(ControlNodeSchema.safeParse(control).success).toBe(true);
    expect(
      new Set(
        value.controlNodes.flatMap((node) =>
          [...node.inputPorts, ...node.outputPorts].map((port) => port.id),
        ),
      ).size,
    ).toBe(value.controlNodes.flatMap((node) => [...node.inputPorts, ...node.outputPorts]).length);
  });
  it('preserves invalid declarative buffers and applies only valid safe mapping declarations', async () => {
    const user = userEvent.setup();
    let mapping: unknown;
    render(
      <MappingEditor
        value={{ kind: 'identity' }}
        onChange={(value) => {
          mapping = value;
        }}
      />,
    );
    const field = screen.getByLabelText('Mapping declaration (JSON)');
    await user.clear(field);
    await user.paste('{"kind":"shell","command":"do something"}');
    expect(screen.getByRole('alert')).toHaveTextContent('not been applied');
    expect(mapping).toBeUndefined();
    await user.clear(field);
    await user.paste('{"kind":"select","path":"/result"}');
    expect(mapping).toEqual({ kind: 'select', path: '/result' });
  });
  it('renames control ports without changing IDs and requires confirmation for removal', async () => {
    const user = userEvent.setup();
    const value = addControl(emptySwarm(), 'router', { x: 0, y: 0 });
    const control = value.controlNodes[0]!;
    const store = createStudioStore(value, 0);
    render(<ControlEditor store={store} control={control} readOnly={false} />);
    const id = control.inputPorts[0]!.id;
    await user.clear(screen.getByLabelText('Input port name'));
    await user.type(screen.getByLabelText('Input port name'), 'renamed');
    expect(store.getState().value.controlNodes[0]!.inputPorts[0]!.id).toBe(id);
    await user.click(screen.getByRole('button', { name: 'Remove input' }));
    expect(store.getState().value.controlNodes[0]!.inputPorts).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Remove port and references' }));
    expect(store.getState().value.controlNodes[0]!.inputPorts).toHaveLength(0);
  });
  it('changes bounded completion policy in the authoritative editor store', async () => {
    const user = userEvent.setup();
    const store = createStudioStore(emptySwarm(), 0);
    render(<SwarmPolicyEditor store={store} readOnly={false} />);
    await user.selectOptions(screen.getByLabelText('Completion condition'), 'end_node');
    expect(store.getState().value.executionPolicy.completion).toBe('end_node');
    expect(store.getState().value.executionPolicy.maxNodeActivations).toBeGreaterThan(0);
  });
});
