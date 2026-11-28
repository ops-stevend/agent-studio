import { describe, expect, it } from 'vitest';
import {
  AgentSessionSchema,
  AgentTurnSchema,
  ApprovalRequestSchema,
  ArtifactSchema,
  ExecutionEventSchema,
  MessageEnvelopeSchema,
  SwarmRunSchema,
  TaskSchema,
  ToolInvocationSchema,
  UsageRecordSchema,
} from '../src/execution.js';
import {
  RUN_TRANSITIONS,
  SESSION_TRANSITIONS,
  TURN_TRANSITIONS,
  RunStateSchema,
  AgentSessionStateSchema,
  AgentTurnStateSchema,
  transitionRunState,
  transitionAgentSessionState,
  transitionAgentTurnState,
} from '../src/lifecycle.js';

const time = '2026-11-28T12:00:00.000Z';
const times = { createdAt: time, updatedAt: time };
const agent = { kind: 'agent', runId: 'run', sessionId: 'session', nodeId: 'worker' } as const;
const human = { kind: 'human', userId: 'local-user' } as const;
const definition = { definitionId: 'custom-agent', versionId: 'published-v1' };
const digest = 'a'.repeat(64);
const message = {
  id: 'message',
  runId: 'run',
  correlationId: 'correlation',
  sender: agent,
  recipient: { ...agent, nodeId: 'reviewer', sessionId: 'review-session' },
  type: 'review_request',
  payload: { objective: 'Review result' },
  createdAt: time,
};
const approval = {
  id: 'approval',
  runId: 'run',
  requester: agent,
  source: 'tool',
  operation: {
    id: 'operation',
    kind: 'send_email',
    parameters: { to: 'example@example.test' },
    fingerprint: digest,
  },
  reason: 'External communication',
  createdAt: time,
  expiresAt: null,
  onExpiry: 'reject',
  state: 'pending',
};

describe('execution lifecycle rules', () => {
  it('checks every run transition against the declared matrix', () => {
    expect(RunStateSchema.options).toHaveLength(12);
    for (const from of RunStateSchema.options)
      for (const to of RunStateSchema.options) {
        if (RUN_TRANSITIONS[from].includes(to)) expect(transitionRunState(from, to)).toBe(to);
        else expect(() => transitionRunState(from, to)).toThrow('Illegal run transition');
      }
  });
  it('checks separate session and turn matrices', () => {
    for (const from of AgentSessionStateSchema.options)
      for (const to of AgentSessionStateSchema.options) {
        if (SESSION_TRANSITIONS[from].includes(to))
          expect(transitionAgentSessionState(from, to)).toBe(to);
        else expect(() => transitionAgentSessionState(from, to)).toThrow();
      }
    for (const from of AgentTurnStateSchema.options)
      for (const to of AgentTurnStateSchema.options) {
        if (TURN_TRANSITIONS[from].includes(to))
          expect(transitionAgentTurnState(from, to)).toBe(to);
        else expect(() => transitionAgentTurnState(from, to)).toThrow();
      }
  });
  it('preserves sessions after a turn and prevents retrying uncertain side effects', () => {
    expect(transitionAgentSessionState('running', 'ready')).toBe('ready');
    expect(transitionAgentTurnState('running', 'completed')).toBe('completed');
    expect(() => transitionAgentTurnState('interrupted', 'running')).toThrow();
    expect(transitionRunState('interrupted', 'queued')).toBe('queued');
    expect(() => transitionRunState('completed', 'queued')).toThrow();
  });
});

describe('execution entities', () => {
  it('pins exact versions and rejects duplicate node pins', () => {
    const run = {
      id: 'run',
      swarm: definition,
      agentVersions: [{ nodeId: 'worker', definition }],
      state: 'created',
      inputs: {},
      limits: {},
      ...times,
    };
    expect(SwarmRunSchema.parse(run).agentVersions[0]?.definition.versionId).toBe('published-v1');
    expect(
      SwarmRunSchema.safeParse({
        ...run,
        agentVersions: [...run.agentVersions, ...run.agentVersions],
      }).success,
    ).toBe(false);
    expect(SwarmRunSchema.safeParse({ ...run, swarm: { definitionId: 'mutable' } }).success).toBe(
      false,
    );
  });
  it('represents unavailable historical provider sessions without SDK state', () => {
    const session = AgentSessionSchema.parse({
      id: 'session',
      runId: 'run',
      nodeId: 'worker',
      agentVersion: definition,
      runtimeId: 'custom-provider',
      state: 'interrupted',
      providerSession: { externalId: 'provider-session-id', status: 'expired' },
      ...times,
    });
    expect(session.providerSession?.status).toBe('expired');
    expect(
      AgentTurnSchema.parse({
        id: 'turn',
        runId: 'run',
        sessionId: session.id,
        nodeId: 'worker',
        correlationId: 'corr',
        sequence: 1,
        state: 'completed',
        inputs: {},
        outputs: { result: true },
        ...times,
      }).outputs,
    ).toEqual({ result: true });
  });
  it('rejects cross-run senders and recipients while allowing explicit human/system identities', () => {
    expect(MessageEnvelopeSchema.parse(message).sender).toEqual(agent);
    expect(MessageEnvelopeSchema.parse({ ...message, sender: human }).sender.kind).toBe('human');
    expect(
      MessageEnvelopeSchema.parse({
        ...message,
        sender: { kind: 'system', componentId: 'scheduler' },
      }).sender.kind,
    ).toBe('system');
    expect(
      MessageEnvelopeSchema.safeParse({ ...message, sender: { ...agent, runId: 'other-run' } })
        .success,
    ).toBe(false);
    expect(
      MessageEnvelopeSchema.safeParse({ ...message, recipient: { ...agent, runId: 'other-run' } })
        .success,
    ).toBe(false);
    expect(
      MessageEnvelopeSchema.safeParse({ ...message, sender: { nodeId: 'worker' } }).success,
    ).toBe(false);
  });
  it('validates task review completion and identity scope', () => {
    const task = {
      id: 'task',
      runId: 'run',
      objective: 'Custom research',
      requirements: ['Evidence'],
      acceptanceCriteria: ['Sources'],
      assignedAgent: agent,
      requestingIdentity: human,
      state: 'awaiting_review',
      limits: {},
      ...times,
    };
    expect(TaskSchema.parse(task).revisionCount).toBe(0);
    expect(TaskSchema.safeParse({ ...task, state: 'completed' }).success).toBe(false);
    expect(
      TaskSchema.parse({ ...task, state: 'completed', completionVerdict: 'accepted' })
        .completionVerdict,
    ).toBe('accepted');
    expect(
      TaskSchema.safeParse({ ...task, assignedAgent: { ...agent, runId: 'other' } }).success,
    ).toBe(false);
    expect(TaskSchema.safeParse({ ...task, parentTaskId: 'task' }).success).toBe(false);
  });
  it('requires managed artifact references and matching producer sessions', () => {
    const artifact = {
      id: 'artifact',
      runId: 'run',
      sessionId: 'session',
      producer: agent,
      name: 'Report',
      description: '',
      mimeType: 'text/markdown',
      sizeBytes: 200,
      checksum: digest,
      storage: { kind: 'managed', objectId: 'object' },
      createdAt: time,
    };
    expect(ArtifactSchema.parse(artifact).storage.objectId).toBe('object');
    expect(
      ArtifactSchema.safeParse({
        ...artifact,
        storage: { kind: 'managed', objectId: '../../secret' },
      }).success,
    ).toBe(false);
    expect(ArtifactSchema.safeParse({ ...artifact, sessionId: 'other' }).success).toBe(false);
    expect(ArtifactSchema.safeParse({ ...artifact, sizeBytes: -1 }).success).toBe(false);
  });
  it('ties approval decisions and consumption state to the exact operation record', () => {
    expect(ApprovalRequestSchema.parse(approval).operation.fingerprint).toBe(digest);
    const decision = { action: 'approve', userId: 'local-user', decidedAt: time, reason: '' };
    expect(ApprovalRequestSchema.safeParse({ ...approval, state: 'approved' }).success).toBe(false);
    expect(
      ApprovalRequestSchema.safeParse({ ...approval, state: 'rejected', decision }).success,
    ).toBe(false);
    expect(
      ApprovalRequestSchema.safeParse({ ...approval, state: 'consumed', decision }).success,
    ).toBe(false);
    expect(
      ApprovalRequestSchema.parse({ ...approval, state: 'consumed', decision, consumedAt: time })
        .state,
    ).toBe('consumed');
    expect(
      ApprovalRequestSchema.safeParse({
        ...approval,
        operation: { ...approval.operation, fingerprint: 'untrusted' },
      }).success,
    ).toBe(false);
  });
  it('requires durable tool/event identifiers and ordered event sequences', () => {
    expect(
      ToolInvocationSchema.parse({
        id: 'call',
        runId: 'run',
        sessionId: 'session',
        turnId: 'turn',
        toolId: 'search',
        toolVersion: '1',
        arguments: {},
        idempotencyKey: 'once',
        state: 'requested',
        result: null,
        ...times,
      }).result,
    ).toBeNull();
    const event = {
      id: 'event',
      runId: 'run',
      sequence: 1,
      correlationId: 'corr',
      type: 'run.started',
      occurredAt: time,
      actor: human,
      payload: {},
    };
    expect(ExecutionEventSchema.parse(event).sequence).toBe(1);
    expect(ExecutionEventSchema.safeParse({ ...event, sequence: 0 }).success).toBe(false);
    expect(
      ExecutionEventSchema.safeParse({ ...event, actor: { ...agent, runId: 'other' } }).success,
    ).toBe(false);
  });
  it('distinguishes unavailable, actual zero and estimated usage', () => {
    const usage = {
      id: 'usage',
      runId: 'run',
      runtimeId: 'runtime',
      inputTokens: { status: 'actual', value: 0 },
      outputTokens: { status: 'unavailable', value: null },
      costUsd: { status: 'estimated', value: 0.03 },
      recordedAt: time,
    };
    expect(UsageRecordSchema.parse(usage).outputTokens.value).toBeNull();
    expect(
      UsageRecordSchema.safeParse({ ...usage, costUsd: { status: 'unavailable', value: 0 } })
        .success,
    ).toBe(false);
    expect(
      UsageRecordSchema.safeParse({ ...usage, inputTokens: { status: 'actual', value: null } })
        .success,
    ).toBe(false);
    expect(
      UsageRecordSchema.safeParse({ ...usage, inputTokens: { status: 'actual', value: -1 } })
        .success,
    ).toBe(false);
  });
});
