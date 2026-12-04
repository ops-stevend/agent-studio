import { describe, expect, it } from 'vitest';
import { MessageEnvelopeSchema, MessageTypeSchema } from '@swarm-studio/domain';
import {
  evaluateCommunication,
  type CommunicationDecision,
  type CommunicationOperation,
  type TrustedCommunicationContext,
} from '../src/communication-policy.js';

const sender = {
  kind: 'agent',
  runId: 'run',
  nodeId: 'sender',
  sessionId: 'sender-session',
} as const;
const recipient = { ...sender, nodeId: 'recipient', sessionId: 'recipient-session' };
const message = MessageEnvelopeSchema.parse({
  id: 'message',
  runId: 'run',
  sender,
  recipient,
  type: 'conversation',
  payload: { text: 'hello' },
  correlationId: 'correlation',
  createdAt: '2026-12-03T00:00:00.000Z',
});
const channel = {
  id: 'channel',
  senderId: sender.nodeId,
  recipientId: recipient.nodeId,
  allowedMessageTypes: MessageTypeSchema.options,
};
const context = (): TrustedCommunicationContext => ({
  runId: 'run',
  swarm: { definitionId: 'swarm', versionId: 'published' },
  authenticatedSender: sender,
  sessions: [sender, recipient],
  nowMs: 1_000,
  usage: { runId: 'run', channelId: 'channel', acceptedCount: 0, recentAcceptedAtMs: [] },
  policyApproval: null,
  approval: null,
});
function code(decision: CommunicationDecision): string {
  expect(decision.status).toBe('denied');
  return decision.status === 'denied' ? decision.diagnostics[0]!.code : '';
}
const evaluate = (
  policy: unknown = channel,
  candidate: unknown = message,
  execution: unknown = context(),
): CommunicationDecision => evaluateCommunication([policy], candidate, execution);
function operation(policy: unknown = { ...channel, approval: 'always' }): CommunicationOperation {
  const result = evaluate(policy);
  expect(result.status).toBe('approval_required');
  if (result.status !== 'approval_required') throw new Error('Expected operation');
  return result.operation;
}
function approved(): TrustedCommunicationContext {
  return {
    ...context(),
    approval: { id: 'approval', state: 'approved', expiresAtMs: 2_000, operation: operation() },
  };
}

describe('pure directional communication authorization', () => {
  it('allows all ten declared message types and returns activation without scheduling', () => {
    expect(MessageTypeSchema.options).toHaveLength(10);
    for (const type of MessageTypeSchema.options) {
      expect(
        evaluate({ ...channel, activatesRecipient: true }, { ...message, type }),
      ).toMatchObject({
        status: 'authorized',
        channelId: 'channel',
        activatesRecipient: true,
        effects: { recordAcceptance: true },
      });
    }
    expect(evaluate()).toMatchObject({ activatesRecipient: false });
  });
  it('denies missing, reverse, disabled, duplicate, and data-only grants', () => {
    expect(code(evaluateCommunication([], message, context()))).toBe('communication.direction');
    expect(
      code(evaluate({ ...channel, senderId: recipient.nodeId, recipientId: sender.nodeId })),
    ).toBe('communication.direction');
    expect(code(evaluate({ ...channel, enabled: false }))).toBe('communication.disabled');
    expect(code(evaluateCommunication([channel, channel], message, context()))).toBe(
      'communication.duplicate',
    );
    expect(
      code(
        evaluateCommunication(
          [channel, { ...channel, id: 'second', enabled: false }],
          message,
          context(),
        ),
      ),
    ).toBe('communication.direction');
    expect(
      code(
        evaluate({
          id: 'data',
          source: { nodeId: 'sender', portId: 'out' },
          target: { nodeId: 'recipient', portId: 'in' },
        }),
      ),
    ).toBe('communication.policy');
  });
  it('cannot gain permission through payload data or message envelope options', () => {
    expect(
      code(
        evaluateCommunication(
          [],
          {
            ...message,
            payload: { channels: [channel], approved: true, policyApproval: 'not_required' },
          },
          context(),
        ),
      ),
    ).toBe('communication.direction');
    expect(code(evaluate(channel, { ...message, approved: true }))).toBe('communication.message');
    expect(code(evaluate(channel, { ...message, type: 'invented' }))).toBe('communication.message');
    expect(code(evaluate({ ...channel, allowedMessageTypes: ['error'] }))).toBe(
      'communication.type',
    );
  });
  it('rejects sender impersonation, human/system sender, run crossing and session substitution', () => {
    for (const fake of [
      { ...sender, nodeId: 'other' },
      { ...sender, sessionId: 'other' },
      { kind: 'human', userId: 'user' },
      { kind: 'system', componentId: 'engine' },
    ])
      expect(code(evaluate(channel, { ...message, sender: fake }))).toBe('communication.identity');
    for (const candidate of [
      { ...message, runId: 'other' },
      { ...message, sender: { ...sender, runId: 'other' } },
      { ...message, recipient: { ...recipient, runId: 'other' } },
    ])
      expect(code(evaluate(channel, candidate))).toBe('communication.message');
    expect(
      code(evaluate(channel, { ...message, recipient: { ...recipient, sessionId: 'other' } })),
    ).toBe('communication.identity');
    expect(code(evaluate(channel, message, { ...context(), sessions: [sender] }))).toBe(
      'communication.identity',
    );
    expect(code(evaluate(channel, message, { ...context(), sessions: [recipient] }))).toBe(
      'communication.identity',
    );
    expect(code(evaluate(channel, message, { ...context(), runId: 'other' }))).toBe(
      'communication.context',
    );
    expect(code(evaluate(channel, { ...message, delivery: 'delivered' }))).toBe(
      'communication.lifecycle',
    );
  });
  it('bounds the complete normalized UTF-8 envelope, including escaped characters', () => {
    const candidate = { ...message, payload: { text: 'é🙂\n"' } };
    const size = Buffer.byteLength(JSON.stringify(candidate), 'utf8');
    expect(evaluate({ ...channel, maxMessageBytes: size }, candidate).status).toBe('authorized');
    expect(code(evaluate({ ...channel, maxMessageBytes: size - 1 }, candidate))).toBe(
      'communication.size',
    );
    expect(code(evaluate({ ...channel, payloadSchema: { type: 'string' } }))).toBe(
      'communication.payload',
    );
    expect(
      evaluate({
        ...channel,
        payloadSchema: {
          type: 'object',
          required: ['text'],
          properties: { text: { type: 'string' } },
          additionalProperties: false,
        },
      }).status,
    ).toBe('authorized');
    expect(code(evaluate({ ...channel, payloadSchema: { type: 'invalid' } }))).toBe(
      'communication.policy',
    );
  });
  it('enforces cumulative and sliding-window count boundaries without mutating usage', () => {
    const execution = context();
    execution.usage = { ...execution.usage, acceptedCount: 2, recentAcceptedAtMs: [500, 501] };
    const before = structuredClone(execution);
    expect(evaluate({ ...channel, maxMessages: 3 }, message, execution).status).toBe('authorized');
    expect(code(evaluate({ ...channel, maxMessages: 2 }, message, execution))).toBe(
      'communication.count',
    );
    const policy = { ...channel, rateLimit: { count: 1, windowMs: 500 } };
    expect(code(evaluate(policy, message, execution))).toBe('communication.rate');
    execution.usage.recentAcceptedAtMs = [500];
    expect(evaluate(policy, message, execution).status).toBe('authorized');
    execution.usage.recentAcceptedAtMs = [1_000, 1_000];
    expect(
      code(evaluate({ ...policy, rateLimit: { count: 2, windowMs: 500 } }, message, execution)),
    ).toBe('communication.rate');
    execution.usage.recentAcceptedAtMs = before.usage.recentAcceptedAtMs;
    expect(execution).toEqual(before);
  });
  it('fails closed on malformed contexts and usage, including ambiguous session rosters', () => {
    for (const execution of [
      null,
      undefined,
      {},
      { ...context(), approved: true },
      { ...context(), nowMs: NaN },
      { ...context(), nowMs: -1 },
      { ...context(), sessions: [sender, { ...recipient, sessionId: sender.sessionId }] },
      { ...context(), sessions: [sender, sender, recipient] },
      { ...context(), usage: undefined },
      { ...context(), usage: { ...context().usage, acceptedCount: -1 } },
      { ...context(), usage: { ...context().usage, recentAcceptedAtMs: [1] } },
      {
        ...context(),
        usage: { ...context().usage, acceptedCount: 1, recentAcceptedAtMs: [1_001] },
      },
      { ...context(), policyApproval: false },
      { ...context(), approval: true },
    ])
      expect(code(evaluateCommunication([channel], message, execution))).toBe(
        'communication.context',
      );
    for (const usage of [
      { ...context().usage, runId: 'other' },
      { ...context().usage, channelId: 'other' },
    ])
      expect(code(evaluate(channel, message, { ...context(), usage }))).toBe('communication.usage');
  });
  it('rejects hostile non-JSON objects without evaluating getters or throwing', () => {
    let accessed = false;
    const hostile = Object.defineProperty({}, 'payload', {
      enumerable: true,
      get() {
        accessed = true;
        throw new Error();
      },
    });
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    for (const invalid of [hostile, cyclic, new Date(), Object.create({ secret: 'inherited' })]) {
      expect(evaluate(channel, invalid).status).toBe('denied');
      expect(evaluate(channel, message, invalid).status).toBe('denied');
    }
    expect(accessed).toBe(false);
  });
});

describe('trusted operation-bound approval projection', () => {
  const policy = { ...channel, approval: 'always' };
  it('requires explicit policy resolution and approval without accepting Boolean bypasses', () => {
    expect(evaluate(policy).status).toBe('approval_required');
    expect(code(evaluate({ ...channel, approval: 'policy' }))).toBe(
      'communication.approval_policy',
    );
    expect(
      evaluate({ ...channel, approval: 'policy' }, message, {
        ...context(),
        policyApproval: 'not_required',
      }).status,
    ).toBe('authorized');
    expect(
      evaluate({ ...channel, approval: 'policy' }, message, {
        ...context(),
        policyApproval: 'required',
      }).status,
    ).toBe('approval_required');
    expect(evaluate(policy, message, { ...context(), policyApproval: 'not_required' }).status).toBe(
      'approval_required',
    );
    expect(evaluate(policy, message, approved())).toMatchObject({
      status: 'authorized',
      effects: { recordAcceptance: true, consumeApprovalId: 'approval' },
    });
  });
  it('rejects every non-approved state and exact expiry boundary', () => {
    for (const state of [
      'pending',
      'rejected',
      'revision_requested',
      'task_cancelled',
      'run_cancelled',
      'expired',
      'consumed',
    ]) {
      const execution = approved();
      expect(
        code(
          evaluate(policy, message, { ...execution, approval: { ...execution.approval, state } }),
        ),
      ).toBe('communication.approval');
    }
    for (const expiresAtMs of [999, 1_000]) {
      const execution = approved();
      execution.approval!.expiresAtMs = expiresAtMs;
      expect(code(evaluate(policy, message, execution))).toBe('communication.approval');
    }
    const execution = approved();
    execution.approval!.expiresAtMs = null;
    expect(evaluate(policy, message, execution).status).toBe('authorized');
  });
  it('binds every reviewed message field, swarm pin and full channel policy', () => {
    for (const changed of [
      { ...message, id: 'other' },
      { ...message, type: 'error' },
      { ...message, payload: { text: 'changed' } },
      { ...message, correlationId: 'other' },
      { ...message, causationId: 'other' },
      { ...message, createdAt: '2026-12-03T00:00:01.000Z' },
    ])
      expect(code(evaluate(policy, changed, approved()))).toBe('communication.approval');
    expect(code(evaluate({ ...policy, activatesRecipient: true }, message, approved()))).toBe(
      'communication.approval',
    );
    expect(
      code(
        evaluate(policy, message, {
          ...approved(),
          swarm: { definitionId: 'swarm', versionId: 'other' },
        }),
      ),
    ).toBe('communication.approval');
    const execution = approved();
    execution.approval!.operation.parameters.message.recipient.sessionId = 'other';
    expect(code(evaluate(policy, message, execution))).toBe('communication.approval');
  });
  it('preserves own prototype-named payload keys and isolates returned operations', () => {
    const candidate = {
      ...message,
      payload: JSON.parse('{"__proto__":{"permission":"deny"},"text":"hello"}') as unknown,
    };
    const result = evaluate(policy, candidate);
    expect(result.status).toBe('approval_required');
    if (result.status !== 'approval_required') throw new Error('Expected operation');
    expect(Object.hasOwn(result.operation.parameters.message.payload as object, '__proto__')).toBe(
      true,
    );
    const execution = context();
    execution.approval = {
      id: 'approval',
      state: 'approved',
      expiresAtMs: null,
      operation: result.operation,
    };
    expect(evaluate(policy, candidate, execution).status).toBe('authorized');
    expect(code(evaluate(policy, { ...candidate, payload: { text: 'hello' } }, execution))).toBe(
      'communication.approval',
    );
    result.operation.parameters.channel.enabled = false;
    (result.operation.parameters.message.payload as Record<string, unknown>).text = 'changed';
    expect(candidate.payload).toEqual(
      JSON.parse('{"__proto__":{"permission":"deny"},"text":"hello"}'),
    );
    expect(channel).not.toHaveProperty('enabled');
    expect(context().swarm.versionId).toBe('published');
  });
});
