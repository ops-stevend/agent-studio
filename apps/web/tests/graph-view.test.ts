import { describe, expect, it } from 'vitest';
import {
  CommunicationChannelSchema,
  DataConnectionSchema,
  PortDefinitionSchema,
} from '@swarm-studio/domain';
import { emptySwarm } from '../src/features/studio/graph.js';
import {
  communicationConnectionProblem,
  diagnosticSelection,
  isCommunicationConnection,
} from '../src/features/studio/graph-view.js';
import { conversationHandles } from '../src/features/studio/graph.js';
function graph() {
  return {
    ...emptySwarm(),
    agentNodes: ['a', 'b'].map((id) => ({
      kind: 'agent' as const,
      id,
      definition: { definitionId: 'worker', versionId: 'v1' },
      overrides: { inputDefaults: {} },
    })),
    controlNodes: [
      {
        kind: 'end' as const,
        id: 'end',
        name: 'End',
        inputPorts: [],
        outputPorts: [],
        outcome: 'completed' as const,
      },
    ],
  };
}
const candidate = {
  source: 'a',
  target: 'b',
  sourceHandle: conversationHandles.output,
  targetHandle: conversationHandles.input,
};
describe('graph communication boundaries and diagnostic selection', () => {
  it('focuses valid targets and sources when only a public binding ID is diagnosed', () => {
    const port = PortDefinitionSchema.parse({
      id: 'public-input',
      name: 'Input',
      direction: 'input',
      schema: true,
    });
    const value = {
      ...graph(),
      inputs: [
        {
          port,
          targets: [
            { nodeId: 'a', portId: 'in' },
            { nodeId: 'b', portId: 'in' },
          ],
        },
      ],
      outputs: [
        {
          port: { ...port, id: 'public-output', direction: 'output' as const },
          source: { nodeId: 'b', portId: 'out' },
        },
      ],
    };
    const issue = {
      severity: 'error' as const,
      code: 'binding.invalid',
      path: '/inputs/0/port',
      message: 'Invalid binding',
    };
    expect(diagnosticSelection(value, { ...issue, bindingId: 'public-input' })).toEqual({
      nodes: ['a', 'b'],
      edge: null,
    });
    expect(diagnosticSelection(value, { ...issue, bindingId: 'public-output' })).toEqual({
      nodes: ['b'],
      edge: null,
    });
  });
  it('separates conversation handles from data ports and rejects control endpoints or active duplicates', () => {
    const value = graph();
    expect(isCommunicationConnection(candidate)).toBe(true);
    expect(
      isCommunicationConnection({ ...candidate, sourceHandle: 'out', targetHandle: 'in' }),
    ).toBe(false);
    expect(communicationConnectionProblem(value, candidate)).toBeNull();
    expect(communicationConnectionProblem(value, { ...candidate, target: 'end' })).toMatch(
      /Only agent/,
    );
    expect(communicationConnectionProblem(value, { ...candidate, targetHandle: 'in' })).toMatch(
      /conversation input/,
    );
    const channel = CommunicationChannelSchema.parse({
      id: 'channel',
      senderId: 'a',
      recipientId: 'b',
      allowedMessageTypes: ['conversation'],
    });
    expect(
      communicationConnectionProblem({ ...value, communicationChannels: [channel] }, candidate),
    ).toMatch(/already exists/);
    expect(
      communicationConnectionProblem(
        { ...value, communicationChannels: [{ ...channel, enabled: false }] },
        candidate,
      ),
    ).toBeNull();
  });
  it('focuses both endpoints and the exact channel or data edge identified by a diagnostic', () => {
    const value = {
      ...graph(),
      communicationChannels: [
        CommunicationChannelSchema.parse({
          id: 'channel',
          senderId: 'a',
          recipientId: 'b',
          allowedMessageTypes: ['conversation'],
        }),
      ],
      dataConnections: [
        DataConnectionSchema.parse({
          id: 'data',
          source: { nodeId: 'a', portId: 'out' },
          target: { nodeId: 'b', portId: 'in' },
        }),
      ],
    };
    const base = { severity: 'error' as const, code: 'invalid', path: '', message: 'Invalid' };
    expect(diagnosticSelection(value, { ...base, channelId: 'channel' })).toEqual({
      nodes: ['a', 'b'],
      edge: 'channel',
    });
    expect(diagnosticSelection(value, { ...base, connectionId: 'data' })).toEqual({
      nodes: ['a', 'b'],
      edge: 'data',
    });
    expect(diagnosticSelection(value, { ...base, nodeIds: ['missing', 'b'] })).toEqual({
      nodes: ['b'],
      edge: null,
    });
  });
});
