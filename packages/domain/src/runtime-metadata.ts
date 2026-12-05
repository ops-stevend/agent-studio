import { z } from 'zod';
import { IdSchema, JsonSchemaSchema } from './common.js';

export const RuntimeCapabilitiesSchema = z
  .strictObject({
    model: z.boolean(),
    workspace: z.boolean(),
    persistentSessions: z.boolean(),
    streaming: z.boolean(),
    cancellation: z.boolean(),
    usage: z.boolean(),
    structuredOutputs: z.boolean(),
    toolExecution: z.array(z.enum(['host', 'provider', 'mcp'])).max(3),
  })
  .refine(
    (value) => new Set(value.toolExecution).size === value.toolExecution.length,
    'Tool execution mechanisms must be unique',
  );
export type RuntimeCapabilities = z.infer<typeof RuntimeCapabilitiesSchema>;
export const RuntimeMetadataSchema = z.strictObject({
  id: IdSchema,
  version: z.string().min(1).max(128),
  label: z.string().min(1).max(256),
  description: z.string().max(4096),
  kind: z.enum(['test_demo', 'external']),
  replaySafety: z.enum(['safe', 'uncertain']),
  capabilities: RuntimeCapabilitiesSchema,
  configurationSchema: JsonSchemaSchema,
  reasoningSchema: JsonSchemaSchema.optional(),
});
export type RuntimeMetadata = z.infer<typeof RuntimeMetadataSchema>;
export const RuntimeDiagnosticSchema = z.strictObject({
  code: IdSchema,
  severity: z.enum(['info', 'warning', 'error']),
  message: z.string().min(1).max(4096),
  path: z.string().max(1024).optional(),
});
export type RuntimeDiagnostic = z.infer<typeof RuntimeDiagnosticSchema>;
export const RuntimeUsageMetricSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('actual'), value: z.number().finite().nonnegative() }),
  z.strictObject({ status: z.literal('estimated'), value: z.number().finite().nonnegative() }),
  z.strictObject({ status: z.literal('unavailable'), value: z.null() }),
]);
const TokenMetricSchema = RuntimeUsageMetricSchema.refine(
  (metric) => metric.value === null || Number.isSafeInteger(metric.value),
  'Token usage must be a safe integer',
);
export const RuntimeUsageSchema = z.strictObject({
  inputTokens: TokenMetricSchema,
  outputTokens: TokenMetricSchema,
  costUsd: RuntimeUsageMetricSchema,
});
export type RuntimeUsage = z.infer<typeof RuntimeUsageSchema>;
export const RuntimeManagedSessionSchema = z.strictObject({
  runId: IdSchema,
  sessionId: IdSchema,
  runtimeId: IdSchema,
  adapterVersion: z.string().min(1).max(128),
  externalId: z.string().min(1).max(2048),
  status: z.enum(['active', 'expired', 'unavailable', 'closed']),
});
export type RuntimeManagedSession = z.infer<typeof RuntimeManagedSessionSchema>;

export const RuntimeAdapterMetadataSchema = RuntimeMetadataSchema;
export type RuntimeAdapterMetadata = RuntimeMetadata;
