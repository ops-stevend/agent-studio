import { z } from 'zod';
import {
  IdSchema,
  JsonObjectSchema,
  SwarmRunSchema,
  AgentSessionSchema,
  AgentTurnSchema,
  ExecutionEventSchema,
  ApprovalRequestSchema,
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
});
export const RunEventsResponseSchema = z.strictObject({
  items: z.array(ExecutionEventSchema),
  nextCursor: z.number().nullable(),
});
export type RunDetail = z.infer<typeof RunDetailResponseSchema>;
