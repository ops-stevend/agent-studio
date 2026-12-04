import { describe, expect, it } from 'vitest';
import { createDefaultRuntimeCatalog } from '@swarm-studio/runtimes';
import { type AgentCatalog } from '../src/agent-api.js';
import {
  DraftSwarmDefinitionSchema,
  SwarmDefinitionSchema,
  DataConnectionSchema,
  CommunicationChannelSchema,
} from '@swarm-studio/domain';
import { makeAgent as makeBaseAgent, makeSwarm } from '../../domain/tests/fixtures.js';
import {
  SwarmEditorResponseSchema,
  CreateSwarmRequestSchema,
  UpdateSwarmRequestSchema,
  validateSwarmDesign,
  swarmSchemaDiagnostics,
} from '../src/swarm-api.js';

// These reusable designs have a real typed input seed; unseeded cases are tested separately.
function makeAgent(id = 'custom') {
  const agent = makeBaseAgent(id);
  agent.inputPorts[0]!.default = 'Seed objective';
  return agent;
}

function design() {
  const swarm = makeSwarm();
  swarm.canvas.nodes.worker = { x: 10, y: 20 };
  return swarm;
}

describe('swarm editor contracts and design validation', () => {
  it('requires a visible dynamic-validation choice for unknown identity compatibility', () => {
    const swarm = design();
    swarm.dataConnections.push(
      DataConnectionSchema.parse({
        id: 'typed-edge',
        source: { nodeId: 'worker', portId: 'result' },
        target: { nodeId: 'worker', portId: 'objective' },
      }),
    );
    const agent = makeAgent();
    agent.outputPorts[0]!.schema = { type: 'string', pattern: '^a' };
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({
        code: 'connection.validation_required',
        severity: 'error',
        connectionId: 'typed-edge',
      }),
    );
    swarm.dataConnections[0]!.validationMode = 'dynamic';
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'connection.dynamic_validation', severity: 'warning' }),
    );
    swarm.dataConnections[0]!.validationMode = 'static';
    swarm.dataConnections[0]!.mapping = { kind: 'select', path: '' };
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'connection.dynamic_validation', severity: 'warning' }),
    );
  });

  it('rejects known incompatibility even when dynamic validation is selected', () => {
    const swarm = design();
    swarm.dataConnections.push(
      DataConnectionSchema.parse({
        id: 'typed-edge',
        validationMode: 'dynamic',
        source: { nodeId: 'worker', portId: 'result' },
        target: { nodeId: 'worker', portId: 'objective' },
      }),
    );
    const agent = makeAgent();
    agent.outputPorts[0]!.schema = { type: 'number' };
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'connection.incompatible', severity: 'error' }),
    );
    swarm.dataConnections[0]!.enabled = false;
    expect(validateSwarmDesign(swarm, [agent])).toEqual([]);
  });

  it('allows bounded feedback and checks explicitly declared completion destinations', () => {
    const swarm = design();
    swarm.dataConnections.push(
      DataConnectionSchema.parse({
        id: 'feedback',
        source: { nodeId: 'worker', portId: 'result' },
        target: { nodeId: 'worker', portId: 'objective' },
      }),
    );
    const agent = makeAgent();
    expect(validateSwarmDesign(swarm, [agent])).toEqual([
      expect.objectContaining({ code: 'cycle.bounded', severity: 'warning' }),
    ]);
    swarm.executionPolicy.completion = 'end_node';
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'completion.end_missing' }),
    );
    swarm.controlNodes.push({
      id: 'end',
      name: 'Finish',
      kind: 'end',
      outcome: 'completed',
      inputPorts: [{ ...agent.inputPorts[0]!, id: 'end-input' }],
      outputPorts: [],
    });
    swarm.canvas.nodes.end = { x: 200, y: 20 };
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'cycle.end_unreachable', nodeId: 'worker' }),
    );
    swarm.dataConnections.push(
      DataConnectionSchema.parse({
        id: 'exit',
        source: { nodeId: 'worker', portId: 'result' },
        target: { nodeId: 'end', portId: 'end-input' },
      }),
    );
    expect(validateSwarmDesign(swarm, [agent])).toEqual([]);
    swarm.executionPolicy.completion = 'outputs_ready';
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'completion.outputs_missing' }),
    );
    swarm.outputs.push({
      port: agent.outputPorts[0]!,
      source: { nodeId: 'worker', portId: 'result' },
    });
    expect(validateSwarmDesign(swarm, [agent])).toEqual([]);
  });

  it('rejects invalid execution bounds instead of requiring extra explicit-limit flags', () => {
    const swarm = design();
    swarm.dataConnections.push(
      DataConnectionSchema.parse({
        id: 'feedback',
        source: { nodeId: 'worker', portId: 'result' },
        target: { nodeId: 'worker', portId: 'objective' },
      }),
    );
    expect(
      validateSwarmDesign({ ...swarm, executionPolicy: { maxNodeActivations: 0 } }, [makeAgent()]),
    ).toContainEqual(
      expect.objectContaining({ severity: 'error', path: '/executionPolicy/maxNodeActivations' }),
    );
    expect(
      validateSwarmDesign({ ...swarm, executionPolicy: { limits: { maxDurationMs: null } } }, [
        makeAgent(),
      ]),
    ).toContainEqual(
      expect.objectContaining({ severity: 'error', path: '/executionPolicy/limits/maxDurationMs' }),
    );
    const omitted = { ...swarm };
    Reflect.deleteProperty(omitted, 'executionPolicy');
    expect(validateSwarmDesign(omitted, [makeAgent()])).toEqual([
      expect.objectContaining({ code: 'cycle.bounded', severity: 'warning' }),
    ]);
  });

  it('requires an enabled End path when non-End nodes are present', () => {
    const swarm = design();
    const agent = makeAgent();
    swarm.executionPolicy.completion = 'end_node';
    swarm.controlNodes.push({
      id: 'end',
      name: 'Finish',
      kind: 'end',
      outcome: 'completed',
      inputPorts: [{ ...agent.inputPorts[0]!, id: 'end-input' }],
      outputPorts: [],
    });
    swarm.canvas.nodes.end = { x: 200, y: 0 };
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'completion.end_unreachable' }),
    );
    swarm.dataConnections.push(
      DataConnectionSchema.parse({
        id: 'finish',
        source: { nodeId: 'worker', portId: 'result' },
        target: { nodeId: 'end', portId: 'end-input' },
      }),
    );
    expect(validateSwarmDesign(swarm, [agent])).toEqual([]);
  });
  it('resolves exact published pins for independently configured instances', () => {
    const swarm = design();
    swarm.agentNodes.push({
      ...swarm.agentNodes[0]!,
      id: 'second',
      overrides: { ...swarm.agentNodes[0]!.overrides, name: 'Other instance' },
    });
    swarm.canvas.nodes.second = { x: 100, y: 200 };
    expect(validateSwarmDesign(swarm, [makeAgent()])).toEqual([]);
    const wrongVersion = { ...makeAgent(), versionId: 'custom-v2' };
    expect(
      validateSwarmDesign(swarm, [wrongVersion]).filter(
        (issue) => issue.code === 'agent.unresolved_version',
      ),
    ).toHaveLength(2);
  });

  it('returns missing-reference diagnostics without discarding a draft', () => {
    const { publishedAt: _publishedAt, ...source } = design();
    expect(_publishedAt).toBeDefined();
    const draft = DraftSwarmDefinitionSchema.parse({ ...source, state: 'draft', versionId: null });
    expect(CreateSwarmRequestSchema.safeParse({ value: draft }).success).toBe(true);
    expect(UpdateSwarmRequestSchema.safeParse({ value: draft, expectedRevision: 0 }).success).toBe(
      true,
    );
    expect(validateSwarmDesign(draft, [])).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'agent.unresolved_version',
        nodeId: 'worker',
      }),
    );
  });

  it('rejects duplicate and unreferenced agent versions in editor projections', () => {
    const resource = { value: design(), revision: 0, archivedAt: null };
    expect(
      SwarmEditorResponseSchema.safeParse({ resource, agents: [makeAgent()], diagnostics: [] })
        .success,
    ).toBe(true);
    expect(
      SwarmEditorResponseSchema.safeParse({
        resource,
        agents: [makeAgent(), makeAgent()],
        diagnostics: [],
      }).success,
    ).toBe(false);
    expect(
      SwarmEditorResponseSchema.safeParse({
        resource,
        agents: [makeAgent('other')],
        diagnostics: [],
      }).success,
    ).toBe(false);
    expect(
      SwarmEditorResponseSchema.safeParse({
        resource,
        agents: [],
        diagnostics: validateSwarmDesign(resource.value, []),
      }).success,
    ).toBe(true);
  });

  it('checks input defaults and reduced numeric/cost limits against pinned versions', () => {
    const swarm = design();
    const node = swarm.agentNodes[0]!;
    node.overrides.inputDefaults = { objective: 10 };
    node.overrides.limits = { maxTurns: 21, maxTokens: null, costAccounting: 'best_effort' };
    const agent = makeAgent();
    agent.limits.maxTokens = 100;
    agent.limits.costAccounting = 'required';
    expect(validateSwarmDesign(swarm, [agent]).map((issue) => issue.code)).toEqual([
      'override.input_default',
      'override.limit',
      'override.limit',
      'override.cost_accounting',
      'input.unresolved',
      'entry.missing',
    ]);
    node.overrides.inputDefaults = { objective: 'A valid question' };
    node.overrides.limits = { maxTurns: 10, maxTokens: 50, costAccounting: 'required' };
    expect(validateSwarmDesign(swarm, [agent])).toEqual([]);
    node.overrides.inputDefaults = { unknown: 'text' };
    expect(validateSwarmDesign(swarm, [agent])[0]?.code).toBe('override.input_default');
  });

  it('checks edge node existence and handle directions without inventing compatibility', () => {
    const swarm = design();
    swarm.dataConnections.push({
      id: 'wire',
      source: { nodeId: 'worker', portId: 'objective' },
      target: { nodeId: 'missing', portId: 'result' },
      enabled: true,
      delivery: 'on_output',
      activation: 'when_ready',
      mapping: { kind: 'identity' },
      validationMode: 'static',
      correlation: 'preserve',
      queue: 'fifo',
      required: true,
    });
    const issues = validateSwarmDesign(swarm, [makeAgent()]);
    expect(issues).toContainEqual(
      expect.objectContaining({
        code: 'connection.port_missing',
        connectionId: 'wire',
        nodeId: 'worker',
      }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({
        code: 'connection.node_missing',
        connectionId: 'wire',
        nodeId: 'missing',
      }),
    );
    swarm.dataConnections[0]!.source.portId = 'result';
    swarm.dataConnections[0]!.target = { nodeId: 'worker', portId: 'objective' };
    expect(validateSwarmDesign(swarm, [makeAgent()])).toEqual([
      expect.objectContaining({ code: 'cycle.bounded', severity: 'warning' }),
    ]);
  });

  it('checks exposed port addresses and communication endpoints', () => {
    const swarm = design();
    swarm.inputs.push({
      port: makeAgent().inputPorts[0]!,
      targets: [{ nodeId: 'worker', portId: 'result' }],
    });
    swarm.outputs.push({
      port: makeAgent().outputPorts[0]!,
      source: { nodeId: 'worker', portId: 'objective' },
    });
    swarm.communicationChannels.push({
      id: 'talk',
      senderId: 'worker',
      recipientId: 'missing',
      enabled: true,
      allowedMessageTypes: ['conversation'],
      maxMessageBytes: 1024,
      maxMessages: null,
      rateLimit: null,
      approval: 'always',
      activatesRecipient: false,
    });
    const codes = validateSwarmDesign(swarm, [makeAgent()]).map((issue) => issue.code);
    expect(codes).toContain('communication.node_missing');
    expect(codes.filter((code) => code === 'connection.port_missing')).toHaveLength(2);
  });

  it('checks layout membership and warns for absent optional positions', () => {
    const swarm = design();
    delete swarm.canvas.nodes.worker;
    swarm.canvas.nodes.orphan = { x: 0, y: 0 };
    expect(validateSwarmDesign(swarm, [makeAgent()])).toEqual([
      expect.objectContaining({ code: 'layout.node_missing', severity: 'error', nodeId: 'orphan' }),
      expect.objectContaining({
        code: 'layout.position_missing',
        severity: 'warning',
        nodeId: 'worker',
      }),
    ]);
  });

  it('keeps structural diagnostics actionable without submitted values', () => {
    const swarm = design();
    swarm.agentNodes[0]!.id = 'SECRET_DUPLICATE_VALUE';
    swarm.agentNodes.push({ ...swarm.agentNodes[0]! });
    const parsed = SwarmDefinitionSchema.safeParse(swarm);
    expect(parsed.success).toBe(false);
    if (parsed.success) throw new Error('Expected invalid fixture');
    const diagnostics = swarmSchemaDiagnostics(parsed.error);
    expect(diagnostics).toContainEqual(
      expect.objectContaining({ message: 'Duplicate node identifier' }),
    );
    expect(JSON.stringify(diagnostics)).not.toContain('SECRET_DUPLICATE_VALUE');
  });

  it('rejects cyclic/deep values before recursive parsing', () => {
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(validateSwarmDesign(cyclic, [])[0]?.code).toBe('json.bounds');
  });
});

const catalog = (): AgentCatalog => ({
  runtimes: createDefaultRuntimeCatalog(),
  tools: [],
  credentialReferences: [],
  workspaces: [],
  presets: [],
});
describe('authoritative swarm readiness', () => {
  it('permits registered metadata without claiming execution and rejects unavailable references', () => {
    const swarm = design();
    const agent = makeAgent();
    agent.runtime.runtimeId = 'custom';
    expect(validateSwarmDesign(swarm, [agent], { catalog: catalog() })).toEqual([
      expect.objectContaining({
        code: 'runtime.execution_unavailable',
        severity: 'warning',
        nodeId: 'worker',
      }),
    ]);
    agent.runtime.runtimeId = 'unknown';
    agent.runtime.credentialRef = 'missing-credential';
    agent.runtime.workspaceId = 'missing-workspace';
    agent.tools.push({
      toolId: 'missing-tool',
      version: '1',
      resourcePermissions: {},
      approval: 'never',
    });
    const diagnostics = validateSwarmDesign(swarm, [agent], { catalog: catalog() });
    for (const code of [
      'runtime.unregistered',
      'runtime.credential_reference',
      'runtime.workspace_reference',
      'tool.unregistered',
    ])
      expect(diagnostics).toContainEqual(
        expect.objectContaining({ code, severity: 'error', nodeId: 'worker' }),
      );
  });
  it('checks required runtime configuration and registered tool permissions', () => {
    const swarm = design();
    const agent = makeAgent();
    agent.runtime.runtimeId = 'custom';
    const metadata = catalog();
    metadata.runtimes[0]!.configSchema = { type: 'object', required: ['deployment'] };
    metadata.tools.push({
      id: 'tool',
      version: '1',
      name: 'Tool',
      description: '',
      executionAvailable: false,
      unavailableReason: 'Metadata only',
      resourcePermissionsSchema: { type: 'object', required: ['resource'] },
    });
    agent.tools.push({ toolId: 'tool', version: '1', approval: 'always', resourcePermissions: {} });
    expect(validateSwarmDesign(swarm, [agent], { catalog: metadata })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'runtime.config', severity: 'error' }),
        expect.objectContaining({ code: 'tool.permissions', severity: 'error' }),
      ]),
    );
  });
  it('never treats manual activation or conversation as a required typed input', () => {
    const swarm = design();
    const agent = makeBaseAgent();
    agent.activation.mode = 'manual';
    swarm.communicationChannels.push(
      CommunicationChannelSchema.parse({
        id: 'self-talk',
        senderId: 'worker',
        recipientId: 'worker',
        allowedMessageTypes: ['conversation'],
        activatesRecipient: true,
      }),
    );
    expect(validateSwarmDesign(swarm, [agent])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'input.unresolved',
          nodeId: 'worker',
          portId: 'objective',
        }),
        expect.objectContaining({
          code: 'entry.feedback_unseeded',
          nodeIds: ['worker'],
          connectionIds: ['self-talk'],
        }),
      ]),
    );
    agent.inputPorts = [];
    expect(
      validateSwarmDesign(swarm, [agent]).filter((entry) => entry.severity === 'error'),
    ).toEqual([]);
  });
  it('rejects unseeded data feedback and accepts defaults or public input seeds', () => {
    const swarm = design();
    const agent = makeBaseAgent();
    swarm.dataConnections.push(
      DataConnectionSchema.parse({
        id: 'feedback',
        source: { nodeId: 'worker', portId: 'result' },
        target: { nodeId: 'worker', portId: 'objective' },
      }),
    );
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'entry.feedback_unseeded', connectionIds: ['feedback'] }),
    );
    swarm.agentNodes[0]!.overrides.inputDefaults.objective = 'seed';
    expect(
      validateSwarmDesign(swarm, [agent]).filter((entry) => entry.severity === 'error'),
    ).toEqual([]);
    swarm.agentNodes[0]!.overrides.inputDefaults = {};
    swarm.inputs.push({
      port: agent.inputPorts[0]!,
      targets: [{ nodeId: 'worker', portId: 'objective' }],
    });
    expect(
      validateSwarmDesign(swarm, [agent]).filter((entry) => entry.severity === 'error'),
    ).toEqual([]);
  });
  it('does not count disabled or incompatible edges as input coverage', () => {
    const swarm = design();
    const agent = makeBaseAgent();
    swarm.dataConnections.push(
      DataConnectionSchema.parse({
        id: 'disabled',
        enabled: false,
        source: { nodeId: 'worker', portId: 'result' },
        target: { nodeId: 'worker', portId: 'objective' },
      }),
    );
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'input.unresolved' }),
    );
    swarm.dataConnections[0]!.enabled = true;
    agent.outputPorts[0]!.schema = { type: 'number' };
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'input.unresolved' }),
    );
  });
  it('checks public binding contracts and preserves unknown compatibility as a visible warning', () => {
    const swarm = design();
    const agent = makeBaseAgent();
    swarm.inputs.push({
      port: { ...agent.inputPorts[0]!, schema: { type: 'number' } },
      targets: [{ nodeId: 'worker', portId: 'objective' }],
    });
    swarm.outputs.push({
      port: { ...agent.outputPorts[0]!, schema: { type: 'number' } },
      source: { nodeId: 'worker', portId: 'result' },
    });
    expect(validateSwarmDesign(swarm, [agent])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'binding.input_incompatible',
          bindingId: 'objective',
          nodeId: 'worker',
        }),
        expect.objectContaining({ code: 'binding.output_incompatible', bindingId: 'result' }),
        expect.objectContaining({ code: 'input.unresolved' }),
      ]),
    );
    swarm.inputs[0]!.port.schema = { type: 'string', pattern: '^a' };
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'binding.input_dynamic', severity: 'warning' }),
    );
  });
  it('requires configured control ports and checks transform mappings', () => {
    const swarm = design();
    const agent = makeAgent();
    swarm.controlNodes.push({
      id: 'transform',
      kind: 'transform',
      name: 'Transform',
      inputPorts: [agent.inputPorts[0]!],
      outputPorts: [{ ...agent.outputPorts[0]!, schema: { type: 'number' } }],
      mapping: { kind: 'identity' },
    });
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'control.mapping_incompatible', nodeId: 'transform' }),
    );
    swarm.controlNodes = [
      {
        id: 'end',
        kind: 'end',
        name: 'End',
        outcome: 'completed',
        inputPorts: [],
        outputPorts: [],
      },
    ];
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'control.inputs_missing', nodeId: 'end' }),
    );
  });
  it('restricts channels to agents and retains identifiers on malformed entity diagnostics', () => {
    const swarm = design();
    const agent = makeAgent();
    swarm.controlNodes.push({
      id: 'end',
      kind: 'end',
      name: 'End',
      outcome: 'completed',
      inputPorts: [agent.inputPorts[0]!],
      outputPorts: [],
    });
    swarm.communicationChannels.push(
      CommunicationChannelSchema.parse({
        id: 'to-control',
        senderId: 'worker',
        recipientId: 'end',
        allowedMessageTypes: ['conversation'],
      }),
    );
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({
        code: 'communication.node_missing',
        channelId: 'to-control',
        nodeId: 'end',
      }),
    );
    expect(
      validateSwarmDesign(
        {
          ...swarm,
          communicationChannels: [{ ...swarm.communicationChannels[0]!, maxMessageBytes: 0 }],
        },
        [agent],
      ),
    ).toContainEqual(expect.objectContaining({ code: 'swarm.invalid', channelId: 'to-control' }));
  });
  it('accepts bounded mixed conversation/data feedback and rejects disconnected unseeded cycles', () => {
    const swarm = design();
    const agent = makeBaseAgent();
    swarm.agentNodes[0]!.overrides.inputDefaults.objective = 'seed';
    swarm.agentNodes.push({
      ...swarm.agentNodes[0]!,
      id: 'second',
      overrides: { inputDefaults: {} },
    });
    swarm.canvas.nodes.second = { x: 100, y: 100 };
    swarm.dataConnections.push(
      DataConnectionSchema.parse({
        id: 'delivery',
        source: { nodeId: 'worker', portId: 'result' },
        target: { nodeId: 'second', portId: 'objective' },
      }),
    );
    swarm.communicationChannels.push(
      CommunicationChannelSchema.parse({
        id: 'response',
        senderId: 'second',
        recipientId: 'worker',
        allowedMessageTypes: ['task_result'],
        activatesRecipient: true,
      }),
    );
    expect(validateSwarmDesign(swarm, [agent])).toEqual([
      expect.objectContaining({
        code: 'communication.feedback_bounded',
        severity: 'warning',
        nodeIds: ['worker', 'second'],
      }),
    ]);
    swarm.dataConnections[0]!.source.nodeId = 'second';
    swarm.communicationChannels = [];
    expect(validateSwarmDesign(swarm, [agent])).toContainEqual(
      expect.objectContaining({ code: 'entry.feedback_unseeded', nodeId: 'second' }),
    );
  });
});

describe('completion activation reachability', () => {
  for (const completion of ['end_node', 'outputs_ready'] as const) {
    it(`rejects ${completion} satisfied only by an inactive message agent and accepts an activating grant`, () => {
      const starter = makeBaseAgent('starter');
      starter.inputPorts = [];
      starter.activation.mode = 'manual';
      const blocked = makeBaseAgent('blocked');
      blocked.inputPorts = [];
      blocked.activation.mode = 'message';
      const swarm = SwarmDefinitionSchema.parse({
        ...design(),
        agentNodes: [starter, blocked].map((agent) => ({
          kind: 'agent',
          id: agent.id,
          definition: { definitionId: agent.id, versionId: agent.versionId },
        })),
        controlNodes:
          completion === 'end_node'
            ? [
                {
                  id: 'end',
                  kind: 'end',
                  name: 'End',
                  outcome: 'completed',
                  inputPorts: [
                    { id: 'input', name: 'Input', direction: 'input', schema: { type: 'string' } },
                  ],
                },
              ]
            : [],
        dataConnections:
          completion === 'end_node'
            ? [
                {
                  id: 'finish',
                  source: { nodeId: 'blocked', portId: 'result' },
                  target: { nodeId: 'end', portId: 'input' },
                },
              ]
            : [],
        outputs:
          completion === 'outputs_ready'
            ? [{ port: blocked.outputPorts[0], source: { nodeId: 'blocked', portId: 'result' } }]
            : [],
        executionPolicy: { completion },
        canvas: {
          nodes: {
            starter: { x: 0, y: 0 },
            blocked: { x: 100, y: 0 },
            ...(completion === 'end_node' ? { end: { x: 200, y: 0 } } : {}),
          },
        },
      });
      expect(validateSwarmDesign(swarm, [starter, blocked])).toContainEqual(
        expect.objectContaining({
          code:
            completion === 'end_node' ? 'completion.end_inactive' : 'completion.output_inactive',
          severity: 'error',
          nodeId: completion === 'end_node' ? 'end' : 'blocked',
        }),
      );
      swarm.communicationChannels.push(
        CommunicationChannelSchema.parse({
          id: 'start-message',
          senderId: 'starter',
          recipientId: 'blocked',
          allowedMessageTypes: ['task_assignment'],
          activatesRecipient: true,
        }),
      );
      expect(
        validateSwarmDesign(swarm, [starter, blocked]).filter(
          (diagnostic) => diagnostic.severity === 'error',
        ),
      ).toEqual([]);
      swarm.communicationChannels[0]!.enabled = false;
      expect(validateSwarmDesign(swarm, [starter, blocked])).toContainEqual(
        expect.objectContaining({
          code:
            completion === 'end_node' ? 'completion.end_inactive' : 'completion.output_inactive',
        }),
      );
    });
  }
});
