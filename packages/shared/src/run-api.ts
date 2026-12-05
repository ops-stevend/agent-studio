import { z } from 'zod';
import {
  IdSchema,
  JsonObjectSchema,
  SwarmRunSchema,
  AgentSessionSchema,
  AgentTurnSchema,
  ExecutionEventSchema,
  ApprovalRequestSchema,
  TaskSchema,
  MessageEnvelopeSchema,
  UtcTimestampSchema,
} from '@swarm-studio/domain';

export const StartRunRequestSchema = z.strictObject({
  swarmId: IdSchema,
  versionId: IdSchema,
  inputs: JsonObjectSchema.default({}),
});
export const RunInputRequestSchema = z.strictObject({
  correlationId: IdSchema,
  idempotencyKey: IdSchema,
  inputs: JsonObjectSchema,
});
export const ActivateRunNodeRequestSchema = z.strictObject({
  nodeId: IdSchema,
  correlationId: IdSchema,
  idempotencyKey: IdSchema,
  taskId: IdSchema.nullable().optional(),
});
export const RunListResponseSchema = z.strictObject({
  items: z.array(SwarmRunSchema),
  nextCursor: z.string().nullable(),
});
export const RunDetailResponseSchema = z.object({
  run: SwarmRunSchema,
  sessions: z.array(AgentSessionSchema),
  turns: z.array(AgentTurnSchema),
  events: z.array(ExecutionEventSchema),
  approvals: z.array(ApprovalRequestSchema),
  tasks: z.array(TaskSchema),
});
export const RunEventsResponseSchema = z.strictObject({
  items: z.array(ExecutionEventSchema),
  nextCursor: z.number().nullable(),
});
export type RunDetail = z.infer<typeof RunDetailResponseSchema>;
export const RunTasksResponseSchema = z.strictObject({
  items: z.array(TaskSchema),
  nextCursor: z.string().nullable(),
});
export const RunMessagesResponseSchema = z.strictObject({
  items: z.array(MessageEnvelopeSchema),
  nextCursor: z.object({ createdAt: UtcTimestampSchema, id: IdSchema }).nullable(),
});
export const RunInboxResponseSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      message: MessageEnvelopeSchema,
      sequence: z.number().int().positive(),
      taskId: IdSchema.nullable(),
      assignedTurnId: IdSchema.nullable(),
    }),
  ),
  nextCursor: z.number().nullable(),
});
export const RunRejectionsResponseSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      id: IdSchema,
      runId: IdSchema,
      senderSessionId: IdSchema,
      recipientNodeId: IdSchema.nullable(),
      reason: z.string(),
      occurredAt: UtcTimestampSchema,
      details: JsonObjectSchema,
    }),
  ),
  nextCursor: z.string().nullable(),
});
