import { describe, expect, it } from 'vitest';
import {
  AgentDefinitionSchema,
  AgentInstanceSchema,
  CommunicationChannelSchema,
  ConditionSchema,
  ControlNodeSchema,
  DataConnectionSchema,
  MappingSchema,
  PortDefinitionSchema,
  SwarmDefinitionSchema,
} from '../src/definitions.js';

const metadata = { createdAt: '2026-11-28T18:00:00Z', updatedAt: '2026-11-28T18:00:00Z' };
const port = { id: 'request', name: 'Request', direction: 'input', schema: { type: 'string' } };
const agent = {
  id: 'custom',
  state: 'draft',
  name: 'My arbitrary agent',
  systemInstructions: 'Follow the configured task.',
  runtime: { runtimeId: 'custom-runtime' },
  metadata,
};
const swarm = { id: 'workspace', state: 'draft', name: 'Custom workflow', metadata };
const instance = {
  id: 'node-a',
  kind: 'agent',
  definition: { definitionId: 'custom', versionId: 'v1' },
};

describe('universal definitions', () => {
  it.each([
    [
      'engineering',
      {
        type: 'object',
        properties: { diff: { type: 'string' } },
        required: ['diff'],
        additionalProperties: false,
      },
    ],
    ['research', { type: 'array', items: { type: 'string', format: 'uri' } }],
    [
      'email',
      {
        type: 'object',
        properties: { subject: { type: 'string' }, body: { type: 'string' } },
        required: ['subject', 'body'],
      },
    ],
  ])('represents %s using the same provider-independent abstraction', (name, schema) => {
    const parsed = AgentDefinitionSchema.parse({
      ...agent,
      name,
      inputPorts: [{ ...port, schema }],
    });
    expect(parsed.name).toBe(name);
    expect(parsed.inputPorts[0]?.schema).toEqual(schema);
    expect(parsed.limits.maxTurns).toBeGreaterThan(0);
    expect(parsed.state).toBe('draft');
  });

  it('requires published immutable identity while drafts cannot pretend to pin versions', () => {
    expect(AgentDefinitionSchema.safeParse({ ...agent, state: 'published' }).success).toBe(false);
    expect(AgentDefinitionSchema.safeParse({ ...agent, versionId: 'version-1' }).success).toBe(
      false,
    );
    expect(
      AgentDefinitionSchema.parse({
        ...agent,
        state: 'published',
        versionId: 'version-1',
        publishedAt: metadata.createdAt,
      }).versionId,
    ).toBe('version-1');
    expect(
      AgentInstanceSchema.safeParse({ ...instance, definition: { definitionId: 'custom' } })
        .success,
    ).toBe(false);
  });

  it('allows scoped instance configuration without granting tools or credentials', () => {
    expect(
      AgentInstanceSchema.parse({
        ...instance,
        overrides: {
          instructionsAppend: 'Answer concisely.',
          inputDefaults: { request: 'Review' },
        },
      }).overrides.inputDefaults,
    ).toEqual({ request: 'Review' });
    for (const overrides of [
      { tools: [] },
      { runtime: { credentialRef: 'secret' } },
      { permissions: {} },
    ]) {
      expect(AgentInstanceSchema.safeParse({ ...instance, overrides }).success).toBe(false);
    }
  });

  it('checks port direction, stable identifiers, names, defaults and schema correctness', () => {
    expect(PortDefinitionSchema.parse({ ...port, default: 'Ready' }).default).toBe('Ready');
    expect(PortDefinitionSchema.safeParse({ ...port, default: 42 }).success).toBe(false);
    expect(PortDefinitionSchema.safeParse({ ...port, schema: { type: 'imaginary' } }).success).toBe(
      false,
    );
    expect(
      PortDefinitionSchema.safeParse({ ...port, direction: 'output', default: 'Ready' }).success,
    ).toBe(false);
    const duplicate = AgentDefinitionSchema.safeParse({
      ...agent,
      inputPorts: [port, { ...port, id: 'other' }],
    });
    expect(duplicate.success).toBe(false);
    if (!duplicate.success)
      expect(
        duplicate.error.issues.some((issue) => issue.message.includes('Duplicate port name')),
      ).toBe(true);
    expect(
      AgentDefinitionSchema.safeParse({ ...agent, inputPorts: [{ ...port, direction: 'output' }] })
        .success,
    ).toBe(false);
    expect(
      AgentDefinitionSchema.safeParse({
        ...agent,
        inputPorts: [port],
        outputPorts: [{ ...port, direction: 'output' }],
      }).success,
    ).toBe(false);
  });

  it('separates data delivery from conversational authorization', () => {
    const data = {
      id: 'data',
      source: { nodeId: 'node-a', portId: 'result' },
      target: { nodeId: 'node-b', portId: 'request' },
    };
    const channel = {
      id: 'channel',
      senderId: 'node-a',
      recipientId: 'node-b',
      allowedMessageTypes: ['review_request'],
    };
    expect(DataConnectionSchema.parse(data).activation).toBe('when_ready');
    expect(CommunicationChannelSchema.parse(channel).activatesRecipient).toBe(false);
    expect(DataConnectionSchema.safeParse(channel).success).toBe(false);
    expect(CommunicationChannelSchema.safeParse(data).success).toBe(false);
    expect(
      CommunicationChannelSchema.safeParse({
        ...channel,
        allowedMessageTypes: ['review_request', 'review_request'],
      }).success,
    ).toBe(false);
    expect(
      CommunicationChannelSchema.safeParse({ ...channel, payloadSchema: { type: 'nonsense' } })
        .success,
    ).toBe(false);
  });

  it('supports safe conditions and mappings without executable strings', () => {
    expect(ConditionSchema.parse({ op: 'gt', path: '/score', value: 0.9 }).op).toBe('gt');
    expect(ConditionSchema.parse({ op: 'exists', path: '/escaped~1path/~0' }).op).toBe('exists');
    expect(ConditionSchema.safeParse({ op: 'javascript', source: 'process.exit()' }).success).toBe(
      false,
    );
    expect(ConditionSchema.safeParse({ op: 'exists', path: '/bad~escape' }).success).toBe(false);
    expect(
      MappingSchema.parse({
        kind: 'object',
        fields: {
          answer: { kind: 'select', path: '/response' },
          constant: { kind: 'literal', value: true },
        },
      }).kind,
    ).toBe('object');
    expect(MappingSchema.safeParse({ kind: 'script', source: 'return input;' }).success).toBe(
      false,
    );
  });

  it.each([
    { kind: 'swarm_input' },
    { kind: 'swarm_output' },
    {
      kind: 'router',
      outputPorts: [{ ...port, id: 'yes', direction: 'output' }],
      routes: [{ outputPortId: 'yes', condition: { op: 'equals', path: '', value: 'yes' } }],
    },
    { kind: 'join', correlation: 'same_correlation', timeoutMs: 1000, onTimeout: 'fail' },
    { kind: 'transform', mapping: { kind: 'select', path: '/result' } },
    {
      kind: 'human_approval',
      prompt: 'Publish this result?',
      timeoutMs: 1000,
      onTimeout: 'reject',
    },
    { kind: 'end', outcome: 'completed' },
  ])('represents deterministic control $kind separately from agents', (configuration) => {
    expect(ControlNodeSchema.parse({ id: 'control', name: 'Control', ...configuration }).kind).toBe(
      configuration.kind,
    );
  });

  it('rejects dangling local router outputs and incomplete correlated join configuration', () => {
    expect(
      ControlNodeSchema.safeParse({
        id: 'router',
        name: 'Router',
        kind: 'router',
        routes: [{ outputPortId: 'missing', condition: { op: 'exists', path: '' } }],
      }).success,
    ).toBe(false);
    expect(
      ControlNodeSchema.safeParse({ id: 'join', name: 'Join', kind: 'join', correlation: 'any' })
        .success,
    ).toBe(false);
  });

  it('represents bounded feedback without imposing an acyclic graph', () => {
    const nodes = [instance, { ...instance, id: 'node-b' }];
    const edges = [
      {
        id: 'forward',
        source: { nodeId: 'node-a', portId: 'out' },
        target: { nodeId: 'node-b', portId: 'in' },
      },
      {
        id: 'feedback',
        source: { nodeId: 'node-b', portId: 'out' },
        target: { nodeId: 'node-a', portId: 'in' },
      },
    ];
    const parsed = SwarmDefinitionSchema.parse({
      ...swarm,
      agentNodes: nodes,
      dataConnections: edges,
    });
    expect(parsed.dataConnections).toHaveLength(2);
    expect(parsed.executionPolicy.maxNodeActivations).toBeGreaterThan(0);
    expect(
      SwarmDefinitionSchema.safeParse({ ...swarm, agentNodes: [instance, instance] }).success,
    ).toBe(false);
    expect(
      SwarmDefinitionSchema.safeParse({
        ...swarm,
        dataConnections: [edges[0], { ...edges[0], id: 'duplicate' }],
      }).success,
    ).toBe(false);
  });

  it('checks exposed interface direction and published swarm version identity', () => {
    const target = { nodeId: 'node-a', portId: 'in' };
    expect(
      SwarmDefinitionSchema.parse({ ...swarm, inputs: [{ port, targets: [target] }] }).inputs,
    ).toHaveLength(1);
    expect(
      SwarmDefinitionSchema.safeParse({ ...swarm, outputs: [{ port, source: target }] }).success,
    ).toBe(false);
    expect(SwarmDefinitionSchema.safeParse({ ...swarm, state: 'published' }).success).toBe(false);
  });
});
