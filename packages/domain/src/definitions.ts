import { z } from 'zod';
import {
  DefinitionReferenceSchema,
  ExecutionLimitsSchema,
  ExecutionLimitOverridesSchema,
  IdSchema,
  JsonObjectSchema,
  JsonSchemaSchema,
  JsonValueSchema,
  losslessJsonRecordSchema,
  MemoryPolicySchema,
  MessageTypeSchema,
  MetadataSchema,
  PortAddressSchema,
  RuntimeConfigurationSchema,
  SensitivitySchema,
  ToolGrantSchema,
  UtcTimestampSchema,
} from './common.js';
import { validateJsonSchema, validatePayload } from './schema-contracts.js';

function unique(
  values: readonly string[],
  ctx: z.RefinementCtx,
  path: (string | number)[],
  label: string,
) {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (seen.has(value))
      ctx.addIssue({
        code: 'custom',
        path: [...path, index],
        message: `Duplicate ${label}: ${value}`,
      });
    seen.add(value);
  });
}

export const PortDefinitionSchema = z
  .strictObject({
    id: IdSchema,
    name: z.string().trim().min(1).max(128),
    description: z.string().default(''),
    direction: z.enum(['input', 'output']),
    schema: JsonSchemaSchema,
    required: z.boolean().default(true),
    default: JsonValueSchema.optional(),
    cardinality: z.enum(['one', 'many']).default('one'),
    sensitivity: SensitivitySchema.default('internal'),
    semanticType: z.string().min(1).optional(),
  })
  .superRefine((port, ctx) => {
    for (const diagnostic of validateJsonSchema(port.schema)) {
      ctx.addIssue({ code: 'custom', path: ['schema'], message: diagnostic.message });
    }
    if (Object.hasOwn(port, 'default')) {
      if (port.direction !== 'input')
        ctx.addIssue({
          code: 'custom',
          path: ['default'],
          message: 'Only input ports can have defaults',
        });
      for (const diagnostic of validatePayload(port.schema, port.default)) {
        ctx.addIssue({ code: 'custom', path: ['default'], message: diagnostic.message });
      }
    }
  });
export type PortDefinition = z.infer<typeof PortDefinitionSchema>;

function checkPorts(
  inputPorts: PortDefinition[],
  outputPorts: PortDefinition[],
  ctx: z.RefinementCtx,
) {
  unique(
    [...inputPorts, ...outputPorts].map((port) => port.id),
    ctx,
    ['ports'],
    'port identifier',
  );
  for (const [ports, direction, field] of [
    [inputPorts, 'input', 'inputPorts'],
    [outputPorts, 'output', 'outputPorts'],
  ] as const) {
    unique(
      ports.map((port) => port.name),
      ctx,
      [field],
      'port name',
    );
    ports.forEach((port, index) => {
      if (port.direction !== direction)
        ctx.addIssue({
          code: 'custom',
          path: [field, index, 'direction'],
          message: `Expected ${direction} port`,
        });
    });
  }
}

export const ActivationPolicySchema = z.strictObject({
  mode: z.enum(['manual', 'required_inputs', 'any_input', 'message']).default('required_inputs'),
  allowReactivation: z.boolean().default(true),
});
export const AgentLifecycleConfigurationSchema = z.strictObject({
  completion: z.enum(['explicit', 'outputs_ready', 'turn_complete']).default('explicit'),
  onError: z.enum(['fail', 'pause']).default('fail'),
  idleTimeoutMs: z.number().int().positive().nullable().default(null),
  retry: z
    .strictObject({
      /** Total attempts, including the initial attempt. */
      maxAttempts: z.number().int().min(1).max(10).default(1),
      initialDelayMs: z.number().int().min(0).max(3_600_000).default(1_000),
      maxDelayMs: z.number().int().min(0).max(3_600_000).default(30_000),
      backoff: z.enum(['fixed', 'exponential']).default('fixed'),
    })
    .superRefine((retry, ctx) => {
      if (retry.maxDelayMs < retry.initialDelayMs)
        ctx.addIssue({
          code: 'custom',
          path: ['maxDelayMs'],
          message: 'Maximum delay must be at least the initial delay',
        });
    })
    .prefault({}),
});
const agentFields = {
  id: IdSchema,
  name: z.string().trim().min(1).max(200),
  description: z.string().default(''),
  roleDescription: z.string().default(''),
  icon: z.string().min(1).nullable().default(null),
  tags: z.array(z.string().min(1)).default([]),
  systemInstructions: z.string().min(1),
  runtime: RuntimeConfigurationSchema,
  inputPorts: z.array(PortDefinitionSchema).default([]),
  outputPorts: z.array(PortDefinitionSchema).default([]),
  tools: z.array(ToolGrantSchema).default([]),
  memory: MemoryPolicySchema.prefault({}),
  activation: ActivationPolicySchema.prefault({}),
  limits: ExecutionLimitsSchema.prefault({}),
  lifecycle: AgentLifecycleConfigurationSchema.prefault({}),
  metadata: MetadataSchema,
};
const draftIdentity = {
  state: z.literal('draft'),
  versionId: z.null().default(null),
  revision: z.number().int().nonnegative().default(0),
};
const publishedIdentity = {
  state: z.literal('published'),
  versionId: IdSchema,
  publishedAt: UtcTimestampSchema,
};
function checkAgent(
  agent: {
    inputPorts: PortDefinition[];
    outputPorts: PortDefinition[];
    tools: { toolId: string }[];
  },
  ctx: z.RefinementCtx,
) {
  checkPorts(agent.inputPorts, agent.outputPorts, ctx);
  unique(
    agent.tools.map((tool) => tool.toolId),
    ctx,
    ['tools'],
    'tool grant',
  );
}
export const DraftAgentDefinitionSchema = z
  .strictObject({ ...agentFields, ...draftIdentity })
  .superRefine(checkAgent);
export const PublishedAgentDefinitionSchema = z
  .strictObject({ ...agentFields, ...publishedIdentity })
  .superRefine(checkAgent);
export const AgentDefinitionSchema = z.discriminatedUnion('state', [
  DraftAgentDefinitionSchema,
  PublishedAgentDefinitionSchema,
]);
export type AgentDefinition = z.infer<typeof AgentDefinitionSchema>;
export type PublishedAgentDefinition = z.infer<typeof PublishedAgentDefinitionSchema>;

/** Overrides deliberately exclude grants, memory access and runtime credentials. */
export const AgentInstanceOverridesSchema = z.strictObject({
  name: z.string().trim().min(1).optional(),
  instructionsAppend: z.string().optional(),
  inputDefaults: JsonObjectSchema.default({}),
  limits: ExecutionLimitOverridesSchema.optional(),
});
export const AgentInstanceSchema = z.strictObject({
  kind: z.literal('agent'),
  id: IdSchema,
  definition: DefinitionReferenceSchema,
  overrides: AgentInstanceOverridesSchema.prefault({}),
});
export type AgentInstance = z.infer<typeof AgentInstanceSchema>;

/** JSON Pointers select data only; no expressions, scripts or property evaluation. */
export const JsonPointerSchema = z
  .string()
  .regex(/^(?:\/(?:[^~/]|~[01])*)*$/, 'Expected an RFC 6901 JSON Pointer');
const leafConditionSchemas = [
  z.strictObject({ op: z.literal('exists'), path: JsonPointerSchema }),
  z.strictObject({ op: z.literal('equals'), path: JsonPointerSchema, value: JsonValueSchema }),
  z.strictObject({ op: z.literal('boolean'), path: JsonPointerSchema, value: z.boolean() }),
  z.strictObject({
    op: z.enum(['gt', 'gte', 'lt', 'lte']),
    path: JsonPointerSchema,
    value: z.number(),
  }),
] as const;
export const ConditionSchema = z.discriminatedUnion('op', leafConditionSchemas);
export type Condition = z.infer<typeof ConditionSchema>;
export const MappingSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('identity') }),
  z.strictObject({ kind: z.literal('select'), path: JsonPointerSchema }),
  z.strictObject({
    kind: z.literal('object'),
    fields: losslessJsonRecordSchema(
      z.string().min(1),
      z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('select'), path: JsonPointerSchema }),
        z.strictObject({ kind: z.literal('literal'), value: JsonValueSchema }),
      ]),
    ),
  }),
]);
export type Mapping = z.infer<typeof MappingSchema>;

export const DataConnectionSchema = z.strictObject({
  id: IdSchema,
  source: PortAddressSchema,
  target: PortAddressSchema,
  enabled: z.boolean().default(true),
  delivery: z.enum(['on_output', 'on_completion']).default('on_output'),
  condition: ConditionSchema.optional(),
  activation: z.enum(['none', 'when_ready', 'immediate']).default('when_ready'),
  mapping: MappingSchema.prefault({ kind: 'identity' }),
  validationMode: z.enum(['static', 'dynamic']).default('static'),
  correlation: z.enum(['preserve', 'new']).default('preserve'),
  queue: z.enum(['fifo', 'latest']).default('fifo'),
  required: z.boolean().default(true),
});
export type DataConnection = z.infer<typeof DataConnectionSchema>;
export const CommunicationChannelSchema = z
  .strictObject({
    id: IdSchema,
    senderId: IdSchema,
    recipientId: IdSchema,
    enabled: z.boolean().default(true),
    allowedMessageTypes: z.array(MessageTypeSchema).min(1),
    maxMessageBytes: z.number().int().positive().default(65_536),
    maxMessages: z.number().int().positive().nullable().default(null),
    rateLimit: z
      .strictObject({ count: z.number().int().positive(), windowMs: z.number().int().positive() })
      .nullable()
      .default(null),
    approval: z.enum(['always', 'policy', 'never']).default('never'),
    activatesRecipient: z.boolean().default(false),
    payloadSchema: JsonSchemaSchema.optional(),
  })
  .superRefine((channel, ctx) => {
    unique(channel.allowedMessageTypes, ctx, ['allowedMessageTypes'], 'message type');
    if (channel.payloadSchema !== undefined)
      for (const diagnostic of validateJsonSchema(channel.payloadSchema)) {
        ctx.addIssue({ code: 'custom', path: ['payloadSchema'], message: diagnostic.message });
      }
  });
export type CommunicationChannel = z.infer<typeof CommunicationChannelSchema>;

const controlFields = {
  id: IdSchema,
  name: z.string().trim().min(1),
  inputPorts: z.array(PortDefinitionSchema).default([]),
  outputPorts: z.array(PortDefinitionSchema).default([]),
};
export const ControlNodeSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({ ...controlFields, kind: z.literal('swarm_input') }),
    z.strictObject({ ...controlFields, kind: z.literal('swarm_output') }),
    z.strictObject({
      ...controlFields,
      kind: z.literal('router'),
      routes: z
        .array(z.strictObject({ outputPortId: IdSchema, condition: ConditionSchema }))
        .min(1),
      fallbackPortId: IdSchema.optional(),
    }),
    z.strictObject({
      ...controlFields,
      kind: z.literal('join'),
      correlation: z.literal('same_correlation'),
      timeoutMs: z.number().int().positive(),
      onTimeout: z.enum(['fail', 'emit_partial']),
    }),
    z.strictObject({ ...controlFields, kind: z.literal('transform'), mapping: MappingSchema }),
    z.strictObject({
      ...controlFields,
      kind: z.literal('human_approval'),
      prompt: z.string().min(1),
      timeoutMs: z.number().int().positive(),
      onTimeout: z.enum(['reject', 'fail']),
    }),
    z.strictObject({
      ...controlFields,
      kind: z.literal('end'),
      outcome: z.enum(['completed', 'failed', 'cancelled']),
    }),
  ])
  .superRefine((node, ctx) => {
    checkPorts(node.inputPorts, node.outputPorts, ctx);
    if (node.kind === 'router') {
      unique(
        node.routes.map((route) => route.outputPortId),
        ctx,
        ['routes'],
        'route output',
      );
      const outputs = new Set(node.outputPorts.map((port) => port.id));
      node.routes.forEach((route, index) => {
        if (!outputs.has(route.outputPortId))
          ctx.addIssue({
            code: 'custom',
            path: ['routes', index, 'outputPortId'],
            message: 'Route must reference an output on this router',
          });
      });
      if (node.fallbackPortId !== undefined && !outputs.has(node.fallbackPortId))
        ctx.addIssue({
          code: 'custom',
          path: ['fallbackPortId'],
          message: 'Fallback must reference an output on this router',
        });
    }
  });
export type ControlNode = z.infer<typeof ControlNodeSchema>;
export const ExposedInputSchema = z.strictObject({
  port: PortDefinitionSchema,
  targets: z.array(PortAddressSchema).min(1),
});
export const ExposedOutputSchema = z.strictObject({
  port: PortDefinitionSchema,
  source: PortAddressSchema,
});
export const SwarmExecutionPolicySchema = z.strictObject({
  limits: ExecutionLimitsSchema.prefault({}),
  completion: z.enum(['all_terminal', 'end_node', 'outputs_ready']).default('all_terminal'),
  failure: z.enum(['fail_fast', 'isolate']).default('fail_fast'),
  maxNodeActivations: z.number().int().positive().default(100),
  maxNestingDepth: z.number().int().positive().default(5),
});
export const CanvasLayoutSchema = z.strictObject({
  nodes: losslessJsonRecordSchema(
    IdSchema,
    z.strictObject({
      x: z.number(),
      y: z.number(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
    }),
  ).default({}),
  viewport: z
    .strictObject({ x: z.number(), y: z.number(), zoom: z.number().positive() })
    .optional(),
});
const swarmFields = {
  id: IdSchema,
  name: z.string().trim().min(1).max(200),
  description: z.string().default(''),
  agentNodes: z.array(AgentInstanceSchema).default([]),
  controlNodes: z.array(ControlNodeSchema).default([]),
  dataConnections: z.array(DataConnectionSchema).default([]),
  communicationChannels: z.array(CommunicationChannelSchema).default([]),
  inputs: z.array(ExposedInputSchema).default([]),
  outputs: z.array(ExposedOutputSchema).default([]),
  executionPolicy: SwarmExecutionPolicySchema.prefault({}),
  canvas: CanvasLayoutSchema.prefault({}),
  metadata: MetadataSchema,
};
type SwarmShape = z.infer<z.ZodObject<typeof swarmFields>>;
function checkSwarm(swarm: SwarmShape, ctx: z.RefinementCtx) {
  unique(
    [...swarm.agentNodes, ...swarm.controlNodes].map((node) => node.id),
    ctx,
    ['nodes'],
    'node identifier',
  );
  unique(
    [...swarm.dataConnections, ...swarm.communicationChannels].map((edge) => edge.id),
    ctx,
    ['connections'],
    'connection identifier',
  );
  unique(
    swarm.dataConnections.map((edge) => JSON.stringify([edge.source, edge.target])),
    ctx,
    ['dataConnections'],
    'directional data connection',
  );
  unique(
    swarm.communicationChannels.map((edge) => JSON.stringify([edge.senderId, edge.recipientId])),
    ctx,
    ['communicationChannels'],
    'directional communication channel',
  );
  checkPorts(
    swarm.inputs.map((binding) => binding.port),
    swarm.outputs.map((binding) => binding.port),
    ctx,
  );
}
export const DraftSwarmDefinitionSchema = z
  .strictObject({ ...swarmFields, ...draftIdentity })
  .superRefine(checkSwarm);
export const PublishedSwarmDefinitionSchema = z
  .strictObject({ ...swarmFields, ...publishedIdentity })
  .superRefine(checkSwarm);
export const SwarmDefinitionSchema = z.discriminatedUnion('state', [
  DraftSwarmDefinitionSchema,
  PublishedSwarmDefinitionSchema,
]);
export type SwarmDefinition = z.infer<typeof SwarmDefinitionSchema>;
export type PublishedSwarmDefinition = z.infer<typeof PublishedSwarmDefinitionSchema>;
