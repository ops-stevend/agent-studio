import { z } from 'zod';
import {
  ArtifactReferenceSchema,
  IdSchema,
  JsonSchemaSchema,
  JsonValueSchema,
  MessageTypeSchema,
  type JsonSchema,
} from './common.js';
import { checkJsonBounds } from './json-bounds.js';

const text = z.string().trim().min(1).max(16_384).regex(/\S/);
const task = { taskId: IdSchema.optional() };
const artifacts = z.array(ArtifactReferenceSchema).max(100).default([]);
const fields = { reason: text, details: JsonValueSchema.default({}), artifacts };
const ActionUnion = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('send_message'),
    recipientNodeId: IdSchema,
    messageType: MessageTypeSchema,
    payload: JsonValueSchema,
  }),
  z.strictObject({
    type: z.literal('delegate_task'),
    recipientNodeId: IdSchema,
    objective: text,
    requirements: z.array(text).max(100),
    acceptanceCriteria: z.array(text).max(100),
    parentTaskId: IdSchema.nullable().optional(),
  }),
  z.strictObject({
    type: z.literal('request_information'),
    ...task,
    recipientNodeId: IdSchema,
    question: text,
  }),
  z.strictObject({ type: z.literal('request_review'), ...task, summary: text, artifacts }),
  z.strictObject({ type: z.literal('submit_result'), ...task, summary: text, artifacts }),
  z.strictObject({
    type: z.literal('request_revision'),
    ...task,
    findings: z
      .array(
        z.strictObject({
          severity: z.enum(['info', 'warning', 'error']),
          description: text,
          artifactId: IdSchema.nullable().default(null),
        }),
      )
      .min(1)
      .max(100),
  }),
  z.strictObject({ type: z.literal('complete_task'), ...task, summary: text }),
  z.strictObject({ type: z.literal('emit_output'), portId: IdSchema, value: JsonValueSchema }),
  z.strictObject({ type: z.literal('request_approval'), ...task, ...fields }),
  z.strictObject({ type: z.literal('escalate_to_human'), ...task, ...fields }),
  z.strictObject({ type: z.literal('acknowledge_task'), ...task }),
  z.strictObject({ type: z.literal('report_progress'), ...task, summary: text }),
  z.strictObject({ type: z.literal('fail_task'), ...task, reason: text }),
]);
/** Structural metadata only; execution still uses the bounded proposal parser below. */
export const OrchestrationActionJsonSchema: JsonSchema = JsonSchemaSchema.parse(
  // Zod attaches non-JSON Standard Schema metadata. Keep only its serialized schema.
  JSON.parse(
    JSON.stringify(
      z.toJSONSchema(ActionUnion, {
        target: 'draft-2020-12',
        io: 'input',
        unrepresentable: 'any',
      }),
    ),
  ),
);
export const OrchestrationActionsJsonSchema: JsonSchema = {
  type: 'array',
  maxItems: 100,
  items: OrchestrationActionJsonSchema,
};
/** These proposals never authenticate identity or grant permission by themselves. */
export const OrchestrationActionSchema = z.unknown().transform((value, ctx) => {
  if (checkJsonBounds(value, 1_048_576).length) {
    ctx.addIssue({ code: 'custom', message: 'Action exceeds JSON bounds' });
    return z.NEVER;
  }
  const parsed = ActionUnion.safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) ctx.addIssue({ ...issue });
    return z.NEVER;
  }
  if (checkJsonBounds(parsed.data, 1_048_576).length) {
    ctx.addIssue({ code: 'custom', message: 'Expanded action exceeds JSON bounds' });
    return z.NEVER;
  }
  return parsed.data;
});
export const OrchestrationActionsSchema = z.unknown().transform((value, ctx) => {
  if (checkJsonBounds(value, 1_048_576).length) {
    ctx.addIssue({ code: 'custom', message: 'Actions exceed JSON bounds' });
    return z.NEVER;
  }
  const parsed = z.array(OrchestrationActionSchema).max(100).safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) ctx.addIssue({ ...issue });
    return z.NEVER;
  }
  if (checkJsonBounds(parsed.data, 1_048_576).length) {
    ctx.addIssue({ code: 'custom', message: 'Expanded actions exceed JSON bounds' });
    return z.NEVER;
  }
  return parsed.data;
});
export type OrchestrationAction = z.infer<typeof OrchestrationActionSchema>;
