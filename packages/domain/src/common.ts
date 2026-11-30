import { z } from 'zod';

/** IDs are opaque; persistence and resolved graph validators enforce relationships. */
export const IdSchema = z
  .string()
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/,
    'Expected an opaque identifier (1–128 safe characters)',
  );
export const UtcTimestampSchema = z.iso.datetime();
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number(),
    z.string(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ]),
);
export const JsonObjectSchema = z.record(z.string(), JsonValueSchema);
export const JsonSchemaSchema = z.union([z.boolean(), JsonObjectSchema]);
export type JsonSchema = z.infer<typeof JsonSchemaSchema>;

export const DefinitionReferenceSchema = z.strictObject({
  definitionId: IdSchema,
  versionId: IdSchema,
});
export type DefinitionReference = z.infer<typeof DefinitionReferenceSchema>;
export const MetadataSchema = z.strictObject({
  createdAt: UtcTimestampSchema,
  updatedAt: UtcTimestampSchema,
  createdBy: z.string().min(1).optional(),
  updatedBy: z.string().min(1).optional(),
});
export const SensitivitySchema = z.enum(['public', 'internal', 'confidential', 'restricted']);
export const ExecutionLimitsSchema = z.strictObject({
  maxTurns: z.number().int().positive().default(20),
  maxMessages: z.number().int().nonnegative().default(100),
  maxToolCalls: z.number().int().nonnegative().default(50),
  maxRevisions: z.number().int().nonnegative().default(3),
  maxDurationMs: z.number().int().positive().default(600_000),
  maxConcurrency: z.number().int().positive().default(4),
  maxTokens: z.number().int().positive().nullable().default(null),
  maxCostUsd: z.number().nonnegative().nullable().default(null),
  costAccounting: z.enum(['best_effort', 'required']).default('best_effort'),
});
export type ExecutionLimits = z.infer<typeof ExecutionLimitsSchema>;
/** Overrides omit absent fields rather than introducing new default limits. */
export const ExecutionLimitOverridesSchema = z.strictObject({
  maxTurns: ExecutionLimitsSchema.shape.maxTurns.removeDefault().optional(),
  maxMessages: ExecutionLimitsSchema.shape.maxMessages.removeDefault().optional(),
  maxToolCalls: ExecutionLimitsSchema.shape.maxToolCalls.removeDefault().optional(),
  maxRevisions: ExecutionLimitsSchema.shape.maxRevisions.removeDefault().optional(),
  maxDurationMs: ExecutionLimitsSchema.shape.maxDurationMs.removeDefault().optional(),
  maxConcurrency: ExecutionLimitsSchema.shape.maxConcurrency.removeDefault().optional(),
  maxTokens: ExecutionLimitsSchema.shape.maxTokens.removeDefault().optional(),
  maxCostUsd: ExecutionLimitsSchema.shape.maxCostUsd.removeDefault().optional(),
  costAccounting: ExecutionLimitsSchema.shape.costAccounting.removeDefault().optional(),
});
export const ToolGrantSchema = z.strictObject({
  toolId: IdSchema,
  version: z.string().min(1),
  resourcePermissions: JsonObjectSchema.default({}),
  approval: z.enum(['always', 'policy', 'never']).default('always'),
});
export const MemoryPolicySchema = z.strictObject({
  mode: z.enum(['stateless', 'session']).default('stateless'),
  includeRunMemory: z.boolean().default(false),
  knowledgeIds: z.array(IdSchema).default([]),
  maxContextTokens: z.number().int().positive().default(16_000),
  maxHistoryTurns: z.number().int().nonnegative().default(20),
  summarization: z.boolean().default(false),
  retentionDays: z.number().int().positive().nullable().default(null),
});
export const MessageTypeSchema = z.enum([
  'task_assignment',
  'information_request',
  'information_response',
  'status_update',
  'review_request',
  'review_feedback',
  'task_result',
  'escalation',
  'error',
  'conversation',
]);
export type MessageType = z.infer<typeof MessageTypeSchema>;
export const ArtifactReferenceSchema = z.strictObject({
  artifactId: IdSchema,
  mimeType: z.string().min(1),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
});
export type ArtifactReference = z.infer<typeof ArtifactReferenceSchema>;
export const PortAddressSchema = z.strictObject({ nodeId: IdSchema, portId: IdSchema });
export const RuntimeConfigurationSchema = z
  .strictObject({
    runtimeId: IdSchema,
    model: z.string().min(1).optional(),
    config: JsonObjectSchema.default({}),
    credentialRef: IdSchema.nullable().default(null),
    workspaceId: IdSchema.nullable().default(null),
    timeoutMs: z.number().int().positive().default(120_000),
  })
  .superRefine((runtime, ctx) => {
    const forbidden = new Set([
      'apikey',
      'token',
      'password',
      'secret',
      'accesstoken',
      'refreshtoken',
      'clientsecret',
      'authorization',
      'privatekey',
      'credentials',
    ]);
    const visit = (value: JsonValue, path: (string | number)[]): void => {
      if (value === null || typeof value !== 'object') return;
      for (const [key, child] of Object.entries(value)) {
        if (
          forbidden.has(key.replace(/[-_\s]/g, '').toLowerCase()) &&
          child !== null &&
          child !== ''
        )
          ctx.addIssue({
            code: 'custom',
            path: ['config', ...path, key],
            message:
              'Store credential material in the credential store and use a credential reference',
            params: { kind: 'credential_material' },
          });
        else visit(child, [...path, key]);
      }
    };
    visit(runtime.config, []);
  });
