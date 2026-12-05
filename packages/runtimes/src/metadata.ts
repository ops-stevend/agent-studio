import { z } from 'zod';
import {
  RuntimeCapabilitiesSchema,
  type RuntimeMetadata,
} from '@swarm-studio/domain/runtime-metadata';
import {
  OrchestrationActionsSchema,
  OrchestrationActionsJsonSchema,
} from '@swarm-studio/domain/orchestration-actions';
import {
  IdSchema,
  JsonObjectSchema,
  JsonSchemaSchema,
  JsonValueSchema,
  MessageTypeSchema,
  losslessJsonRecordSchema,
  type JsonSchema,
} from '@swarm-studio/domain/common';

const demoStepFields = {
  actions: OrchestrationActionsSchema.optional(),
  outputs: losslessJsonRecordSchema(IdSchema, JsonValueSchema).optional(),
  messages: z
    .array(
      z.strictObject({
        recipientNodeId: IdSchema,
        type: MessageTypeSchema,
        payload: JsonValueSchema,
      }),
    )
    .max(100)
    .optional(),
  delayMs: z.number().int().min(0).max(1000).optional(),
  failuresBeforeSuccess: z.number().int().min(0).max(10).optional(),
  failureOutcome: z.enum(['known', 'uncertain']).optional(),
  completion: z.enum(['completed', 'waiting_for_input']).optional(),
};
/** Bounded inert JSON, never expressions, code, network requests or file operations. */
const demoConfigFieldsSchema = z.strictObject({
  ...demoStepFields,
  steps: z.array(z.strictObject(demoStepFields)).min(1).max(1000).optional(),
});
export const DemoRuntimeConfigSchema = JsonObjectSchema.transform((value, ctx) => {
  const parsed = demoConfigFieldsSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  for (const issue of parsed.error.issues) ctx.addIssue({ ...issue });
  return z.NEVER;
});
export type DemoRuntimeConfig = z.infer<typeof DemoRuntimeConfigSchema>;

const stepProperties = {
  actions: OrchestrationActionsJsonSchema,
  outputs: {
    type: 'object',
    propertyNames: { pattern: '^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$' },
    additionalProperties: true,
  },
  messages: {
    type: 'array',
    maxItems: 100,
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['recipientNodeId', 'type', 'payload'],
      properties: {
        recipientNodeId: { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$' },
        type: { enum: MessageTypeSchema.options },
        payload: true,
      },
    },
  },
  delayMs: { type: 'integer', minimum: 0, maximum: 1000 },
  failuresBeforeSuccess: { type: 'integer', minimum: 0, maximum: 10 },
  failureOutcome: { enum: ['known', 'uncertain'] },
  completion: { enum: ['completed', 'waiting_for_input'] },
};
export const DemoRuntimeConfigJsonSchema: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ...stepProperties,
    steps: {
      type: 'array',
      minItems: 1,
      maxItems: 1000,
      items: { type: 'object', additionalProperties: false, properties: stepProperties },
    },
  },
};

export const DemoRuntimeMetadata: RuntimeMetadata = {
  id: 'demo',
  version: '1.0.0',
  label: 'Deterministic test/demo (simulated)',
  description:
    'Simulated configured outputs, messages and failures. No AI provider or external effects.',
  kind: 'test_demo',
  replaySafety: 'safe',
  capabilities: {
    model: false,
    workspace: false,
    persistentSessions: false,
    streaming: true,
    cancellation: true,
    usage: false,
    structuredOutputs: true,
    toolExecution: [],
  },
  configurationSchema: DemoRuntimeConfigJsonSchema,
};

/** Capability metadata is separate from executor registration and authorization. */
export const RuntimeDescriptorSchema = z
  .strictObject({
    id: IdSchema,
    name: z.string().min(1),
    adapterVersion: z.string().min(1).max(128).optional(),
    capabilities: RuntimeCapabilitiesSchema.optional(),
    description: z.string(),
    executionAvailable: z.boolean(),
    unavailableReason: z.string().optional(),
    configSchema: JsonSchemaSchema,
    supports: z.strictObject({
      model: z.boolean(),
      workspace: z.boolean(),
      persistentSessions: z.boolean(),
    }),
    reasoningSchema: JsonSchemaSchema.optional(),
  })
  .superRefine((descriptor, ctx) => {
    if (!descriptor.executionAvailable && !descriptor.unavailableReason?.trim())
      ctx.addIssue({
        code: 'custom',
        path: ['unavailableReason'],
        message: 'An unavailable executor requires a reason',
      });
  });
export type RuntimeDescriptor = z.infer<typeof RuntimeDescriptorSchema>;

export function createDefaultRuntimeCatalog(): RuntimeDescriptor[] {
  return [
    RuntimeDescriptorSchema.parse({
      id: 'custom',
      name: 'Custom configuration',
      description: 'Provider-independent configuration profile for an agent definition.',
      executionAvailable: false,
      unavailableReason: 'No executable adapter is registered for this configuration profile.',
      configSchema: { type: 'object', additionalProperties: true },
      supports: { model: true, workspace: true, persistentSessions: true },
    }),
    RuntimeDescriptorSchema.parse({
      id: 'demo',
      name: DemoRuntimeMetadata.label,
      adapterVersion: DemoRuntimeMetadata.version,
      capabilities: DemoRuntimeMetadata.capabilities,
      description: DemoRuntimeMetadata.description,
      executionAvailable: true,
      configSchema: DemoRuntimeConfigJsonSchema,
      supports: { model: false, workspace: false, persistentSessions: false },
    }),
  ];
}
