// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useStore } from 'zustand';
import { ControlNodeSchema, type SwarmDefinition } from '@swarm-studio/domain';
import { emptySwarm } from '../src/features/studio/graph.js';
import { createStudioStore } from '../src/features/studio/store.js';
import { makeDataConnection } from '../src/features/studio/connections.js';
import {
  ConnectionEditor,
  MappedConnectionDialog,
} from '../src/features/studio/components/ConnectionEditor.js';
function graph(sourceSchema: unknown): SwarmDefinition {
  return {
    ...emptySwarm(),
    controlNodes: [
      ControlNodeSchema.parse({
        id: 'source',
        kind: 'swarm_input',
        name: 'Source',
        outputPorts: [{ id: 'out', name: 'Data', direction: 'output', schema: sourceSchema }],
      }),
      ControlNodeSchema.parse({
        id: 'target',
        kind: 'swarm_output',
        name: 'Target',
        inputPorts: [{ id: 'in', name: 'Result', direction: 'input', schema: { type: 'string' } }],
      }),
    ],
  };
}
afterEach(cleanup);
describe('typed connection controls', () => {
  it('requires explicit acceptance before creating a connection with unknown static compatibility', async () => {
    const user = userEvent.setup();
    const store = createStudioStore(graph({ type: 'string', minLength: 2 }), 0);
    const change = vi.fn();
    render(<MappedConnectionDialog store={store} agents={[]} open onOpenChange={change} />);
    await user.selectOptions(
      screen.getByLabelText('Source output port'),
      JSON.stringify(['source', 'out']),
    );
    await user.selectOptions(
      screen.getByLabelText('Target input port'),
      JSON.stringify(['target', 'in']),
    );
    expect(screen.getByRole('button', { name: 'Create data connection' })).toBeDisabled();
    await user.click(
      screen.getByLabelText('I accept dynamic payload validation for unknown compatibility'),
    );
    await user.click(screen.getByRole('button', { name: 'Create data connection' }));
    expect(store.getState().value.dataConnections[0]?.validationMode).toBe('dynamic');
    expect(store.getState().value.dataConnections[0]?.source.portId).toBe('out');
    expect(change).toHaveBeenCalledWith(false);
  });
  it('edits persisted delivery policy and removes an optional condition completely', async () => {
    const user = userEvent.setup();
    const edge = makeDataConnection({
      source: 'source',
      sourceHandle: 'out',
      target: 'target',
      targetHandle: 'in',
    });
    const store = createStudioStore({ ...graph({ type: 'string' }), dataConnections: [edge] }, 0);
    function Inspector() {
      const current = useStore(store, (state) => state.value.dataConnections[0]!);
      return <ConnectionEditor store={store} edge={current} agents={[]} readOnly={false} />;
    }
    render(<Inspector />);
    await user.selectOptions(screen.getByLabelText('Delivery condition'), 'on_completion');
    await user.click(screen.getByLabelText('Use a delivery condition'));
    expect(store.getState().value.dataConnections[0]?.condition).toEqual({
      op: 'exists',
      path: '',
    });
    await user.click(screen.getByLabelText('Use a delivery condition'));
    expect(Object.hasOwn(store.getState().value.dataConnections[0]!, 'condition')).toBe(false);
    expect(store.getState().value.dataConnections[0]?.delivery).toBe('on_completion');
  });
});
