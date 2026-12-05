import { describe, it, expect } from 'vitest';
import {
  OrchestrationActionSchema,
  OrchestrationActionsSchema,
  OrchestrationActionsJsonSchema,
} from '../src/orchestration-actions.js';
import { transitionTaskState, TASK_TRANSITIONS, TaskStateSchema } from '../src/lifecycle.js';
import { validatePayload } from '../src/schema-contracts.js';
import { deserializeEntity, serializeEntity } from '../src/serialization.js';

const proposals = [
  {
    type: 'send_message',
    recipientNodeId: 'custom-worker',
    messageType: 'conversation',
    payload: 'Hello',
  },
  {
    type: 'delegate_task',
    recipientNodeId: 'custom-worker',
    objective: 'Summarize',
    requirements: [],
    acceptanceCriteria: ['Cited'],
  },
  { type: 'request_information', recipientNodeId: 'custom-worker', question: 'Which source?' },
  { type: 'request_review', summary: 'Review sources' },
  { type: 'submit_result', summary: 'Done' },
  { type: 'request_revision', findings: [{ severity: 'warning', description: 'Add source' }] },
  { type: 'complete_task', summary: 'Accepted' },
  { type: 'emit_output', portId: 'out', value: { result: true } },
  { type: 'request_approval', reason: 'Confirm next step' },
  { type: 'escalate_to_human', reason: 'Need clarification', details: ['Question'] },
  { type: 'acknowledge_task' },
  { type: 'report_progress', summary: 'Reading sources' },
  { type: 'fail_task', reason: 'Source missing' },
];

describe('orchestration proposals and task lifecycle', () => {
  it('supports every generic action and exports equivalent structural metadata', () => {
    const actions = OrchestrationActionsSchema.parse(proposals);
    expect(actions).toHaveLength(13);
    expect(actions[4]).toMatchObject({ type: 'submit_result', artifacts: [] });
    expect(actions[5]).toMatchObject({ findings: [{ artifactId: null }] });
    expect(actions[8]).toMatchObject({ details: {}, artifacts: [] });
    expect(validatePayload(OrchestrationActionsJsonSchema, proposals)).toEqual([]);
    expect(
      validatePayload(OrchestrationActionsJsonSchema, [{ type: 'complete_task' }]),
    ).not.toEqual([]);
    expect(
      validatePayload(OrchestrationActionsJsonSchema, [{ ...proposals[0], sender: 'admin' }]),
    ).not.toEqual([]);
  });

  it('rejects authenticated identities and engine-owned fields on every action', () => {
    const forgedFields = [
      { sender: { nodeId: 'admin' } },
      { runId: 'other' },
      { sessionId: 'other' },
      { approved: true },
      { completionVerdict: 'accepted' },
      { revisionCount: 0 },
      { correlationId: 'chosen' },
      { causationId: 'chosen' },
      { createdAt: '2026-12-04T00:00:00Z' },
    ];
    for (const action of proposals)
      for (const extra of forgedFields)
        expect(OrchestrationActionSchema.safeParse({ ...action, ...extra }).success).toBe(false);
    expect(
      OrchestrationActionSchema.safeParse({ ...proposals[0], taskId: 'invented' }).success,
    ).toBe(false);
    expect(
      OrchestrationActionSchema.safeParse({
        type: 'request_revision',
        findings: [{ severity: 'error', description: 'Fix', reviewer: 'forged' }],
      }).success,
    ).toBe(false);
    expect(OrchestrationActionSchema.safeParse({ type: 'unknown' }).success).toBe(false);
  });

  it('resolves task omission without fabricating a task id and requires useful text', () => {
    expect(OrchestrationActionSchema.parse({ type: 'acknowledge_task' })).not.toHaveProperty(
      'taskId',
    );
    expect(
      OrchestrationActionSchema.parse({ type: 'acknowledge_task', taskId: 'task' }),
    ).toHaveProperty('taskId', 'task');
    for (const summary of ['', '   ', 'x'.repeat(16_385)])
      expect(OrchestrationActionSchema.safeParse({ type: 'submit_result', summary }).success).toBe(
        false,
      );
    expect(
      OrchestrationActionSchema.safeParse({ type: 'request_revision', findings: [] }).success,
    ).toBe(false);
  });

  it('bounds batches and rejects executable/non-JSON values without invoking accessors', () => {
    expect(
      OrchestrationActionsSchema.safeParse(
        Array.from({ length: 101 }, () => ({ type: 'acknowledge_task' })),
      ).success,
    ).toBe(false);
    let invoked = false;
    const payload = Object.defineProperty({}, 'secret', {
      enumerable: true,
      get() {
        invoked = true;
        return 'value';
      },
    });
    expect(
      OrchestrationActionsSchema.safeParse([{ type: 'emit_output', portId: 'out', value: payload }])
        .success,
    ).toBe(false);
    expect(invoked).toBe(false);
    const cycle: unknown[] = [];
    cycle.push(cycle);
    let nested: unknown = null;
    for (let depth = 0; depth < 65; depth++) nested = { child: nested };
    for (const value of [cycle, nested, new Date(), Number.NaN, () => true, 'x'.repeat(1_048_576)])
      expect(
        OrchestrationActionSchema.safeParse({ type: 'emit_output', portId: 'out', value }).success,
      ).toBe(false);
    // Each action is individually small; the aggregate is still bounded.
    expect(
      OrchestrationActionsSchema.safeParse(
        Array.from({ length: 100 }, () => ({
          type: 'emit_output',
          portId: 'out',
          value: 'x'.repeat(12_000),
        })),
      ).success,
    ).toBe(false);
  });

  it('checks limits again after adding schema defaults', () => {
    const action = { type: 'request_approval', reason: 'Confirm', details: '' };
    action.details = 'x'.repeat(1_048_576 - JSON.stringify(action).length);
    expect(JSON.stringify(action)).toHaveLength(1_048_576);
    // The artifacts default would make the accepted proposal exceed its limit.
    expect(OrchestrationActionSchema.safeParse(action).success).toBe(false);
  });

  it('enforces the complete frozen transition matrix and closes terminal states', () => {
    for (const from of TaskStateSchema.options)
      for (const to of TaskStateSchema.options) {
        if (TASK_TRANSITIONS[from].includes(to)) expect(transitionTaskState(from, to)).toBe(to);
        else expect(() => transitionTaskState(from, to)).toThrow('Illegal task transition');
      }
    expect(transitionTaskState('assigned', 'acknowledged')).toBe('acknowledged');
    expect(transitionTaskState('awaiting_review', 'revision_requested')).toBe('revision_requested');
    expect(transitionTaskState('revision_requested', 'awaiting_review')).toBe('awaiting_review');
    for (const state of ['completed', 'failed', 'cancelled'] as const)
      expect(TASK_TRANSITIONS[state]).toEqual([]);
    expect(Object.isFrozen(TASK_TRANSITIONS)).toBe(true);
    for (const transitions of Object.values(TASK_TRANSITIONS))
      expect(Object.isFrozen(transitions)).toBe(true);
  });

  it('round-trips historical tasks without requiring new submission data', () => {
    const task = {
      id: 'task',
      runId: 'run',
      objective: 'Custom work',
      requirements: [],
      acceptanceCriteria: [],
      assignedAgent: null,
      requestingIdentity: { kind: 'human', userId: 'local' },
      state: 'queued',
      limits: {},
      createdAt: '2026-12-04T00:00:00Z',
      updatedAt: '2026-12-04T00:00:00Z',
    };
    const historical = deserializeEntity('task', serializeEntity('task', task));
    expect(historical.submissionSummary).toBeNull();
    expect(
      deserializeEntity(
        'task',
        serializeEntity('task', { ...historical, submissionSummary: 'Evidence delivered' }),
      ).submissionSummary,
    ).toBe('Evidence delivered');
    expect(() =>
      serializeEntity('task', { ...task, submissionSummary: 'x'.repeat(16_385) }),
    ).toThrow();
    expect(() => serializeEntity('task', { ...task, sender: 'forged' })).toThrow();
  });
});
