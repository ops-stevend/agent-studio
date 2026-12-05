import { z } from 'zod';
import {
  IdSchema,
  UtcTimestampSchema,
  JsonValueSchema,
  JsonObjectSchema,
  DefinitionReferenceSchema,
  ExecutionLimitsSchema,
  MessageTypeSchema,
  ArtifactReferenceSchema,
} from './common.js';
import {
  RunStateSchema,
  AgentSessionStateSchema,
  AgentTurnStateSchema,
  TaskStateSchema,
} from './lifecycle.js';
export { TaskStateSchema } from './lifecycle.js';

const NullableId = IdSchema.nullable().default(null);
const NonnegativeInt = z.number().int().nonnegative();
const FailureSchema = z.strictObject({
  code: IdSchema,
  message: z.string().min(1),
  details: JsonObjectSchema.default({}),
});
const Times = { createdAt: UtcTimestampSchema, updatedAt: UtcTimestampSchema };
export const AgentIdentitySchema = z.strictObject({
  kind: z.literal('agent'),
  runId: IdSchema,
  sessionId: IdSchema,
  nodeId: IdSchema,
});
export type AgentIdentity = z.infer<typeof AgentIdentitySchema>;
/** Shape only: authoritative sender identity must be supplied by authenticated execution context. */
export const ExecutionIdentitySchema = z.discriminatedUnion('kind', [
  AgentIdentitySchema,
  z.strictObject({ kind: z.literal('human'), userId: IdSchema }),
  z.strictObject({ kind: z.literal('system'), componentId: IdSchema }),
]);
export type ExecutionIdentity = z.infer<typeof ExecutionIdentitySchema>;

export const SwarmRunSchema = z
  .strictObject({
    id: IdSchema,
    swarm: DefinitionReferenceSchema,
    agentVersions: z.array(
      z.strictObject({ nodeId: IdSchema, definition: DefinitionReferenceSchema }),
    ),
    state: RunStateSchema,
    inputs: JsonObjectSchema,
    outputs: JsonObjectSchema.default({}),
    limits: ExecutionLimitsSchema,
    ...Times,
    startedAt: UtcTimestampSchema.nullable().default(null),
    endedAt: UtcTimestampSchema.nullable().default(null),
    failure: FailureSchema.nullable().default(null),
  })
  .superRefine((run, ctx) => {
    if (new Set(run.agentVersions.map((item) => item.nodeId)).size !== run.agentVersions.length)
      ctx.addIssue({
        code: 'custom',
        path: ['agentVersions'],
        message: 'Each node must pin exactly one agent version',
      });
  });
export type SwarmRun = z.infer<typeof SwarmRunSchema>;

export const AgentSessionSchema = z.strictObject({
  id: IdSchema,
  runId: IdSchema,
  nodeId: IdSchema,
  agentVersion: DefinitionReferenceSchema,
  runtimeId: IdSchema,
  adapterVersion: z.string().min(1).max(128).nullable().default(null),
  state: AgentSessionStateSchema,
  /** Adapter-owned opaque reference; historical mappings survive provider session expiry. */
  providerSession: z
    .strictObject({
      externalId: z.string().min(1).max(2048),
      adapterVersion: z.string().min(1).max(128).optional(),
      status: z.enum(['active', 'expired', 'unavailable', 'closed']),
    })
    .nullable()
    .default(null),
  ...Times,
  currentTaskId: NullableId,
  failure: FailureSchema.nullable().default(null),
});
export type AgentSession = z.infer<typeof AgentSessionSchema>;

export const AgentTurnSchema = z.strictObject({
  id: IdSchema,
  runId: IdSchema,
  sessionId: IdSchema,
  nodeId: IdSchema,
  taskId: NullableId,
  correlationId: IdSchema,
  causationId: NullableId,
  sequence: z.number().int().positive(),
  state: AgentTurnStateSchema,
  inputs: JsonObjectSchema,
  outputs: JsonObjectSchema.default({}),
  ...Times,
  startedAt: UtcTimestampSchema.nullable().default(null),
  endedAt: UtcTimestampSchema.nullable().default(null),
  failure: FailureSchema.nullable().default(null),
});
export type AgentTurn = z.infer<typeof AgentTurnSchema>;

export const TaskSchema = z
  .strictObject({
    id: IdSchema,
    runId: IdSchema,
    parentTaskId: NullableId,
    objective: z.string().min(1),
    requirements: z.array(z.string().min(1)),
    acceptanceCriteria: z.array(z.string().min(1)),
    assignedAgent: AgentIdentitySchema.nullable(),
    requestingIdentity: ExecutionIdentitySchema,
    state: TaskStateSchema,
    artifacts: z.array(ArtifactReferenceSchema).default([]),
    reviewFindings: z
      .array(
        z.strictObject({
          id: IdSchema,
          reviewer: ExecutionIdentitySchema,
          severity: z.enum(['info', 'warning', 'error']),
          description: z.string().min(1),
          artifactId: NullableId,
          createdAt: UtcTimestampSchema,
        }),
      )
      .default([]),
    revisionCount: NonnegativeInt.default(0),
    submissionSummary: z.string().max(16_384).nullable().default(null),
    limits: ExecutionLimitsSchema,
    completionVerdict: z.enum(['accepted', 'rejected', 'failed']).nullable().default(null),
    ...Times,
  })
  .superRefine((task, ctx) => {
    const identities = [
      task.assignedAgent,
      task.requestingIdentity,
      ...task.reviewFindings.map((finding) => finding.reviewer),
    ];
    if (identities.some((identity) => identity?.kind === 'agent' && identity.runId !== task.runId))
      ctx.addIssue({
        code: 'custom',
        message: 'Task agent identities must belong to the task run',
      });
    if (task.parentTaskId === task.id)
      ctx.addIssue({
        code: 'custom',
        path: ['parentTaskId'],
        message: 'Task cannot parent itself',
      });
    if (task.state === 'completed' && task.completionVerdict !== 'accepted')
      ctx.addIssue({
        code: 'custom',
        path: ['completionVerdict'],
        message: 'Completed tasks require an accepted verdict',
      });
  });
export type Task = z.infer<typeof TaskSchema>;

export const MessageEnvelopeSchema = z
  .strictObject({
    id: IdSchema,
    runId: IdSchema,
    correlationId: IdSchema,
    causationId: NullableId,
    sender: ExecutionIdentitySchema,
    recipient: AgentIdentitySchema,
    type: MessageTypeSchema,
    payload: JsonValueSchema,
    createdAt: UtcTimestampSchema,
    delivery: z.enum(['pending', 'delivered', 'processed', 'rejected']).default('pending'),
    deliveredAt: UtcTimestampSchema.nullable().default(null),
    processedAt: UtcTimestampSchema.nullable().default(null),
  })
  .superRefine((message, ctx) => {
    if (message.recipient.runId !== message.runId)
      ctx.addIssue({
        code: 'custom',
        path: ['recipient', 'runId'],
        message: 'Recipient must belong to the message run',
      });
    if (message.sender.kind === 'agent' && message.sender.runId !== message.runId)
      ctx.addIssue({
        code: 'custom',
        path: ['sender', 'runId'],
        message: 'Sender must belong to the message run',
      });
  });
export type MessageEnvelope = z.infer<typeof MessageEnvelopeSchema>;

export const ArtifactSchema = z
  .strictObject({
    id: IdSchema,
    runId: IdSchema,
    taskId: NullableId,
    sessionId: NullableId,
    producer: ExecutionIdentitySchema,
    name: z.string().min(1),
    description: z.string(),
    semanticType: z.string().min(1).nullable().default(null),
    mimeType: z.string().regex(/^[\w!#$&^.+-]+\/[\w!#$&^.+-]+$/),
    sizeBytes: NonnegativeInt,
    checksum: z.string().regex(/^[a-f0-9]{64}$/),
    /** A server-resolved storage key, never an arbitrary path or URL supplied by a model. */
    storage: z.strictObject({ kind: z.literal('managed'), objectId: IdSchema }),
    metadata: JsonObjectSchema.default({}),
    createdAt: UtcTimestampSchema,
  })
  .superRefine((artifact, ctx) => {
    if (
      artifact.producer.kind === 'agent' &&
      (artifact.producer.runId !== artifact.runId ||
        (artifact.sessionId !== null && artifact.producer.sessionId !== artifact.sessionId))
    )
      ctx.addIssue({
        code: 'custom',
        path: ['producer'],
        message: 'Artifact producer must match its run and session',
      });
  });
export type Artifact = z.infer<typeof ArtifactSchema>;

export const ApprovalRequestSchema = z
  .strictObject({
    id: IdSchema,
    runId: IdSchema,
    taskId: NullableId,
    requester: ExecutionIdentitySchema,
    source: z.enum([
      'control_node',
      'agent_escalation',
      'tool',
      'communication',
      'workspace',
      'external_side_effect',
      'budget',
    ]),
    operation: z.strictObject({
      id: IdSchema,
      kind: z.string().min(1),
      parameters: JsonObjectSchema,
      /** Canonical operation+parameter digest computed and checked by the policy service. */
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    }),
    reason: z.string().min(1),
    artifacts: z.array(ArtifactReferenceSchema).default([]),
    createdAt: UtcTimestampSchema,
    expiresAt: UtcTimestampSchema.nullable(),
    onExpiry: z.enum(['reject', 'cancel_task', 'cancel_run']),
    state: z.enum([
      'pending',
      'approved',
      'rejected',
      'revision_requested',
      'task_cancelled',
      'run_cancelled',
      'expired',
      'consumed',
    ]),
    decision: z
      .strictObject({
        action: z.enum(['approve', 'reject', 'request_revision', 'cancel_task', 'cancel_run']),
        userId: IdSchema,
        decidedAt: UtcTimestampSchema,
        reason: z.string(),
      })
      .nullable()
      .default(null),
    consumedAt: UtcTimestampSchema.nullable().default(null),
  })
  .superRefine((request, ctx) => {
    if (request.requester.kind === 'agent' && request.requester.runId !== request.runId)
      ctx.addIssue({
        code: 'custom',
        path: ['requester'],
        message: 'Requester must belong to the approval run',
      });
    const actionByState = {
      approved: 'approve',
      consumed: 'approve',
      rejected: 'reject',
      revision_requested: 'request_revision',
      task_cancelled: 'cancel_task',
      run_cancelled: 'cancel_run',
    } as const;
    if (request.state === 'pending' || request.state === 'expired') {
      if (request.decision !== null)
        ctx.addIssue({
          code: 'custom',
          path: ['decision'],
          message: 'Pending or expired requests cannot have a decision',
        });
    } else if (request.decision?.action !== actionByState[request.state]) {
      ctx.addIssue({
        code: 'custom',
        path: ['decision'],
        message: 'Decision must match approval state',
      });
    }
    if ((request.state === 'consumed') !== (request.consumedAt !== null))
      ctx.addIssue({
        code: 'custom',
        path: ['consumedAt'],
        message: 'Only consumed approvals have a consumption timestamp',
      });
  });
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

export const ToolInvocationSchema = z.strictObject({
  id: IdSchema,
  runId: IdSchema,
  sessionId: IdSchema,
  turnId: IdSchema,
  taskId: NullableId,
  toolId: IdSchema,
  toolVersion: z.string().min(1),
  arguments: JsonObjectSchema,
  approvalRequestId: NullableId,
  idempotencyKey: IdSchema,
  state: z.enum([
    'requested',
    'awaiting_approval',
    'running',
    'completed',
    'failed',
    'cancelled',
    'interrupted',
  ]),
  result: JsonValueSchema,
  failure: FailureSchema.nullable().default(null),
  ...Times,
});
export type ToolInvocation = z.infer<typeof ToolInvocationSchema>;

export const ExecutionEventSchema = z
  .strictObject({
    id: IdSchema,
    runId: IdSchema,
    sequence: z.number().int().positive(),
    correlationId: IdSchema,
    causationId: NullableId,
    sessionId: NullableId,
    turnId: NullableId,
    taskId: NullableId,
    type: z.string().min(1),
    occurredAt: UtcTimestampSchema,
    actor: ExecutionIdentitySchema,
    payload: JsonObjectSchema,
  })
  .superRefine((event, ctx) => {
    if (event.actor.kind === 'agent' && event.actor.runId !== event.runId)
      ctx.addIssue({
        code: 'custom',
        path: ['actor'],
        message: 'Event actor must belong to the event run',
      });
  });
export type ExecutionEvent = z.infer<typeof ExecutionEventSchema>;

const TokenMetricSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('actual'), value: NonnegativeInt }),
  z.strictObject({ status: z.literal('estimated'), value: NonnegativeInt }),
  z.strictObject({ status: z.literal('unavailable'), value: z.null() }),
]);
const CostMetricSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('actual'), value: z.number().nonnegative() }),
  z.strictObject({ status: z.literal('estimated'), value: z.number().nonnegative() }),
  z.strictObject({ status: z.literal('unavailable'), value: z.null() }),
]);
export const UsageRecordSchema = z.strictObject({
  id: IdSchema,
  runId: IdSchema,
  sessionId: NullableId,
  turnId: NullableId,
  toolInvocationId: NullableId,
  runtimeId: IdSchema,
  inputTokens: TokenMetricSchema,
  outputTokens: TokenMetricSchema,
  costUsd: CostMetricSchema,
  recordedAt: UtcTimestampSchema,
});
export type UsageRecord = z.infer<typeof UsageRecordSchema>;
