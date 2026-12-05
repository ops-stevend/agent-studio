import { fixtureAdapter } from './runtime-fixture.js';
import { afterEach, describe, expect, it } from 'vitest';
import {
  openDatabase,
  DefinitionRepository,
  RuntimeRepository,
  QueueRepository,
  type DatabaseContext,
} from '@swarm-studio/database';
import {
  type RuntimeExecutor,
  type RuntimeInvocation,
  type RuntimeResult,
  type OrchestrationAction,
} from '@swarm-studio/domain';
import { ExecutionEngine } from '../src/execution-engine.js';
import { RuntimeExecutionError } from '../src/runtime-error.js';
const timestamp = '2026-12-04T00:00:00.000Z';
const databases: DatabaseContext[] = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});
function setup(
  execute: (input: RuntimeInvocation) => Promise<RuntimeResult>,
  options: {
    revisions?: number;
    approval?: 'always' | 'never' | 'policy';
    activate?: boolean;
    channels?: boolean;
    retry?: number;
    clock?: () => number;
    channelLimit?: number;
    workerInput?: Record<string, unknown>;
    workerDefaults?: Record<string, unknown>;
  } = {},
) {
  const db = openDatabase(':memory:');
  databases.push(db);
  const definitions = new DefinitionRepository(db);
  const agents = ['a', 'b'].map((id) => {
    definitions.createAgent({
      id,
      state: 'draft',
      name: id === 'a' ? 'Botanist' : 'Translator',
      systemInstructions: 'Deterministic fixture',
      runtime: { runtimeId: 'test' },
      activation: { mode: id === 'a' ? 'required_inputs' : 'message', allowReactivation: true },
      inputPorts: id === 'b' && options.workerInput ? [options.workerInput] : [],
      outputPorts: [],
      limits: { maxRevisions: options.revisions ?? 3 },
      lifecycle: { retry: { maxAttempts: options.retry ?? 1, initialDelayMs: 0 } },
      metadata: { createdAt: timestamp, updatedAt: timestamp },
    });
    return definitions.publishAgent(id, 0, `${id}-v1`);
  });
  definitions.createSwarm({
    id: 'team',
    state: 'draft',
    name: 'Arbitrary custom agents',
    agentNodes: agents.map((agent) => ({
      id: agent.id,
      kind: 'agent',
      definition: { definitionId: agent.id, versionId: agent.versionId },
      overrides: agent.id === 'b' ? { inputDefaults: options.workerDefaults ?? {} } : {},
    })),
    communicationChannels:
      options.channels === false
        ? []
        : [
            ['a', 'b'],
            ['b', 'a'],
          ].map(([senderId, recipientId]) => ({
            id: `${senderId}-${recipientId}`,
            senderId,
            recipientId,
            allowedMessageTypes: [
              'conversation',
              'task_assignment',
              'review_request',
              'review_feedback',
              'information_request',
            ],
            activatesRecipient: options.activate ?? true,
            approval: options.approval ?? 'never',
            maxMessages: options.channelLimit ?? null,
          })),
    executionPolicy: { completion: 'all_terminal', maxNodeActivations: 30 },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  const swarm = definitions.publishSwarm('team', 0, 'team-v1');
  const executor: RuntimeExecutor = {
    id: 'test',
    kind: 'test_demo',
    replaySafety: 'safe',
    execute,
  };
  const engine = new ExecutionEngine(db, {
    adapters: [fixtureAdapter(executor)],
    clock: options.clock ?? (() => Date.parse(timestamp)),
  });
  const run = engine.startRun({ swarm, agents, inputs: {} });
  return {
    db,
    engine,
    run,
    executor,
    swarm,
    agents,
    queue: new QueueRepository(db),
    runtime: new RuntimeRepository(db),
  };
}
const result = (actions: OrchestrationAction[]): RuntimeResult => ({
  outputs: {},
  completion: 'completed',
  actions,
});
const delegate: OrchestrationAction = {
  type: 'delegate_task',
  recipientNodeId: 'b',
  objective: 'Translate the plant catalog',
  requirements: ['Preserve taxonomy'],
  acceptanceCriteria: ['Reviewer accepts the result'],
};
async function drain(engine: ExecutionEngine, count = 20) {
  for (let i = 0; i < count; i++) {
    const tick = await engine.tick();
    if (!tick.claimed) break;
  }
}
function loop(input: RuntimeInvocation): Promise<RuntimeResult> {
  if (!input.currentTask) return Promise.resolve(result([delegate]));
  if (input.agent.id === 'b')
    return Promise.resolve(
      result([
        { type: 'acknowledge_task' },
        { type: 'report_progress', summary: 'Working' },
        { type: 'submit_result', summary: 'Catalog translated', artifacts: [] },
      ]),
    );
  return Promise.resolve(
    result(
      input.currentTask.revisionCount === 0
        ? [
            {
              type: 'request_revision',
              findings: [
                { severity: 'warning', description: 'Retain Latin names', artifactId: null },
              ],
            },
          ]
        : [{ type: 'complete_task', summary: 'Accepted translation' }],
    ),
  );
}
describe('SWARM-010 collaboration', () => {
  it('runs assignment, acknowledgment, progress, submission, revision and acceptance for arbitrary agents', async () => {
    const seen: RuntimeInvocation[] = [];
    const f = setup(async (input) => {
      seen.push(input);
      return loop(input);
    });
    await drain(f.engine);
    expect(f.engine.getRun(f.run.id).run.state).toBe('completed');
    const task = f.runtime.list('task', { runId: f.run.id }).items[0]!;
    expect(task).toMatchObject({
      state: 'completed',
      revisionCount: 1,
      completionVerdict: 'accepted',
      submissionSummary: 'Accepted translation',
    });
    expect(task.reviewFindings).toHaveLength(1);
    expect(seen.map((input) => input.agent.id)).toEqual(['a', 'b', 'a', 'b', 'a']);
    expect(seen.slice(1).every((input) => input.currentTask?.id === task.id)).toBe(true);
    expect(
      f.queue.listMessages(f.run.id).items.every((message) => message.delivery === 'processed'),
    ).toBe(true);
  });
  it.each([0, 1, 2])(
    'persists failed verdict and findings at the exact %i revision limit',
    async (revisions) => {
      let worker = 0;
      const f = setup(
        async (input) => {
          if (!input.currentTask) return result([delegate]);
          if (input.agent.id === 'b') {
            worker++;
            return result([{ type: 'submit_result', summary: 'Submitted', artifacts: [] }]);
          }
          return result([
            {
              type: 'request_revision',
              findings: [
                { severity: 'error', description: 'More revisions requested', artifactId: null },
              ],
            },
          ]);
        },
        { revisions },
      );
      await drain(f.engine);
      const task = f.runtime.list('task', { runId: f.run.id }).items[0]!;
      expect(task).toMatchObject({
        state: 'failed',
        completionVerdict: 'failed',
        revisionCount: revisions,
      });
      expect(task.reviewFindings).toHaveLength(revisions + 1);
      expect(worker).toBe(revisions + 1);
      expect(f.engine.getRun(f.run.id).run.state).toBe('failed');
    },
  );
  it('rolls back earlier task and message effects when a later structured action impersonates a sender, retaining an audit', async () => {
    const f = setup(async () =>
      result([
        delegate,
        {
          type: 'send_message',
          recipientNodeId: 'b',
          messageType: 'conversation',
          payload: 'bad',
          sender: { kind: 'system' },
        } as unknown as OrchestrationAction,
      ]),
    );
    await drain(f.engine);
    expect(f.runtime.list('task', { runId: f.run.id }).items).toHaveLength(0);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(0);
    expect(f.queue.listRejected(f.run.id).items).toHaveLength(1);
    expect(f.engine.getRun(f.run.id).run.state).toBe('failed');
  });
  it('rolls back an authorized send when a later task action is unauthorized and records its rejection', async () => {
    const f = setup(async () =>
      result([
        {
          type: 'send_message',
          recipientNodeId: 'b',
          messageType: 'conversation',
          payload: 'first',
        },
        { type: 'complete_task', taskId: 'missing', summary: 'forged acceptance' },
      ]),
    );
    await drain(f.engine);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(0);
    expect(f.queue.listRejected(f.run.id).items[0]).toMatchObject({ reason: 'task.unavailable' });
  });
  it('audits denied directional sends without recording an accepted message', async () => {
    const f = setup(
      async () =>
        result([
          {
            type: 'send_message',
            recipientNodeId: 'b',
            messageType: 'conversation',
            payload: 'denied',
          },
        ]),
      { channels: false },
    );
    await drain(f.engine);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(0);
    expect(f.queue.listRejected(f.run.id).items[0]).toMatchObject({
      reason: 'communication.direction',
    });
  });
  it('rejects self review by an assignee and keeps its task unresolved', async () => {
    const f = setup(async (input) =>
      input.currentTask
        ? result([{ type: 'complete_task', summary: 'I accept my own work' }])
        : result([delegate]),
    );
    await drain(f.engine);
    expect(f.runtime.list('task', { runId: f.run.id }).items[0]?.state).toBe('assigned');
    expect(f.queue.listRejected(f.run.id).items[0]).toMatchObject({ reason: 'task.unauthorized' });
  });
  it('keeps two delegated activation tasks distinct and processes their inboxes in acceptance order', async () => {
    const taskIds: string[] = [];
    const f = setup(async (input) => {
      if (!input.currentTask)
        return result([delegate, { ...delegate, objective: 'Second independent catalog' }]);
      if (input.agent.id === 'b') {
        taskIds.push(input.currentTask.id);
        expect(input.inbox).toHaveLength(1);
        expect(input.inbox[0]?.taskId).toBe(input.currentTask.id);
        return result([{ type: 'submit_result', summary: 'Translated', artifacts: [] }]);
      }
      return result([{ type: 'complete_task', summary: 'Accepted' }]);
    });
    await drain(f.engine);
    expect(new Set(taskIds).size).toBe(2);
    expect(
      f.runtime.list('task', { runId: f.run.id }).items.every((task) => task.state === 'completed'),
    ).toBe(true);
    expect(f.engine.getRun(f.run.id).run.state).toBe('completed');
  });
  it('retains nonactivating messages in FIFO order for a later authorized task turn', async () => {
    const seen: RuntimeInvocation[] = [];
    const f = setup(
      async (input) => {
        seen.push(input);
        return input.agent.id === 'a'
          ? result([
              ...[1, 2].map((payload) => ({
                type: 'send_message' as const,
                recipientNodeId: 'b',
                messageType: 'conversation' as const,
                payload,
              })),
              delegate,
            ])
          : result([]);
      },
      { activate: false },
    );
    await f.engine.tick();
    expect(seen).toHaveLength(1);
    const session = f.engine.getRun(f.run.id).sessions.find((item) => item.nodeId === 'b')!;
    const inbox = f.queue.listInbox(f.run.id, session.id).items;
    expect(inbox.map((item) => item.message.type)).toEqual([
      'conversation',
      'conversation',
      'task_assignment',
    ]);
    expect(inbox.every((item) => item.message.delivery !== 'processed')).toBe(true);
    const task = f.runtime.list('task', { runId: f.run.id }).items[0]!;
    f.engine.activate(f.run.id, {
      nodeId: 'b',
      correlationId: inbox[0]!.message.correlationId,
      taskId: task.id,
      idempotencyKey: 'explicit-task-activation',
    });
    await f.engine.tick();
    expect(seen).toHaveLength(2);
    expect(seen[1]?.inbox.map((item) => item.message.payload)).toEqual(
      inbox.map((item) => item.message.payload),
    );
    expect(seen[1]?.currentTask?.id).toBe(task.id);
    expect(f.queue.listInbox(f.run.id, session.id).items).toHaveLength(0);
  });
  it('retains inbox assignments across a safe retry and processes them only after success', async () => {
    let attempts = 0;
    const f = setup(
      async (input) => {
        if (!input.currentTask) return result([delegate]);
        if (input.agent.id === 'a') return result([{ type: 'complete_task', summary: 'Accepted' }]);
        attempts++;
        expect(input.inbox).toHaveLength(1);
        if (attempts === 1)
          throw new RuntimeExecutionError('Safe transient failure', {
            code: 'test.transient',
            retryable: true,
            outcome: 'known',
          });
        return result([{ type: 'submit_result', summary: 'Done', artifacts: [] }]);
      },
      { retry: 2 },
    );
    await f.engine.tick();
    await f.engine.tick();
    expect(f.queue.listMessages(f.run.id).items[0]?.delivery).toBe('delivered');
    await drain(f.engine);
    expect(attempts).toBe(2);
    expect(f.engine.getRun(f.run.id).run.state).toBe('completed');
    expect(
      f.queue.listMessages(f.run.id).items.every((message) => message.delivery === 'processed'),
    ).toBe(true);
  });
  it('resumes exact approved message operations through internal jobs without replaying their model turns', async () => {
    let senderCalls = 0;
    const f = setup(
      async (input) => {
        if (input.agent.id === 'a') {
          senderCalls++;
          return result([
            {
              type: 'send_message',
              recipientNodeId: 'b',
              messageType: 'conversation',
              payload: 'approved',
            },
          ]);
        }
        return result([]);
      },
      { approval: 'always' },
    );
    await f.engine.tick();
    const approval = f.runtime.list('approval', { runId: f.run.id }).items[0]!;
    expect(approval.state).toBe('pending');
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(0);
    f.engine.resolveApproval(f.run.id, {
      approvalId: approval.id,
      fingerprint: approval.operation.fingerprint,
      decision: 'approve',
    });
    const restarted = new ExecutionEngine(f.db, {
      adapters: [fixtureAdapter(f.executor)],
      clock: () => Date.parse(timestamp),
    });
    await drain(restarted);
    expect(senderCalls).toBe(1);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(1);
    expect(f.runtime.get('approval', approval.id)?.state).toBe('consumed');
    expect(restarted.getRun(f.run.id).run.state).toBe('completed');
    expect(() =>
      restarted.resolveApproval(f.run.id, {
        approvalId: approval.id,
        fingerprint: approval.operation.fingerprint,
        decision: 'approve',
      }),
    ).toThrow();
  });
  it('fails unresolved policy approvals closed', async () => {
    const f = setup(
      async () =>
        result([
          {
            type: 'send_message',
            recipientNodeId: 'b',
            messageType: 'conversation',
            payload: 'unresolved',
          },
        ]),
      { approval: 'policy' },
    );
    await drain(f.engine);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(0);
    expect(f.queue.listRejected(f.run.id).items[0]).toMatchObject({
      reason: 'communication.approval_policy',
    });
  });
  it('does not complete while a delegated task has not been accepted', async () => {
    const f = setup(async (input) => (input.currentTask ? result([]) : result([delegate])));
    await drain(f.engine);
    expect(f.engine.getRun(f.run.id).run.state).toBe('waiting_for_input');
    expect(f.runtime.list('task', { runId: f.run.id }).items[0]?.state).toBe('assigned');
  });
  it.each(['request_approval', 'escalate_to_human'] as const)(
    'resolves %s as a bounded informational operation without executing embedded tool instructions',
    async (type) => {
      let calls = 0;
      const f = setup(async () => {
        calls++;
        return result([
          {
            type,
            reason: 'Need operator input',
            details: { tool: 'erase_workspace', arguments: ['/'] },
            artifacts: [],
          },
        ]);
      });
      await f.engine.tick();
      const approval = f.runtime.list('approval', { runId: f.run.id }).items[0]!;
      f.engine.resolveApproval(f.run.id, {
        approvalId: approval.id,
        fingerprint: approval.operation.fingerprint,
        decision: 'approve',
      });
      await drain(f.engine);
      expect(calls).toBe(1);
      expect(f.runtime.get('approval', approval.id)?.state).toBe('consumed');
      expect(f.runtime.list('tool_invocation', { runId: f.run.id }).items).toHaveLength(0);
    },
  );
  it('cancels an approved but not yet continued message without delivery', async () => {
    const f = setup(
      async () =>
        result([
          {
            type: 'send_message',
            recipientNodeId: 'b',
            messageType: 'conversation',
            payload: 'never delivered',
          },
        ]),
      { approval: 'always' },
    );
    await f.engine.tick();
    const approval = f.runtime.list('approval', { runId: f.run.id }).items[0]!;
    f.engine.resolveApproval(f.run.id, {
      approvalId: approval.id,
      fingerprint: approval.operation.fingerprint,
      decision: 'approve',
    });
    f.engine.cancel(f.run.id);
    await drain(f.engine);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(0);
    expect(f.engine.getRun(f.run.id).run.state).toBe('cancelled');
  });
  it('rejects a mismatched approval fingerprint and an approval expired while waiting', async () => {
    let now = Date.parse(timestamp);
    const f = setup(
      async () =>
        result([
          {
            type: 'send_message',
            recipientNodeId: 'b',
            messageType: 'conversation',
            payload: 'expiry',
          },
        ]),
      { approval: 'always', clock: () => now },
    );
    await f.engine.tick();
    const approval = f.runtime.list('approval', { runId: f.run.id }).items[0]!;
    expect(() =>
      f.engine.resolveApproval(f.run.id, {
        approvalId: approval.id,
        fingerprint: 'f'.repeat(64),
        decision: 'approve',
      }),
    ).toThrow('does not match');
    now = Date.parse(approval.expiresAt!);
    expect(() =>
      f.engine.resolveApproval(f.run.id, {
        approvalId: approval.id,
        fingerprint: approval.operation.fingerprint,
        decision: 'approve',
      }),
    ).toThrow('expired');
    await drain(f.engine);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(0);
  });
  it('rejects authoritative run identity injected into a legacy message', async () => {
    const f = setup(async () => ({
      outputs: {},
      completion: 'completed',
      messages: [
        {
          recipientNodeId: 'b',
          type: 'conversation',
          payload: 'spoofed',
          runId: 'another-run',
        } as unknown as NonNullable<RuntimeResult['messages']>[number],
      ],
    }));
    await drain(f.engine);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(0);
    expect(f.queue.listRejected(f.run.id).items[0]).toMatchObject({ reason: 'message.invalid' });
  });
  it('reserves pending approval capacity and rolls back an over-budget result atomically', async () => {
    const f = setup(
      async () =>
        result(
          [1, 2].map((payload) => ({
            type: 'send_message',
            recipientNodeId: 'b',
            messageType: 'conversation',
            payload,
          })),
        ),
      { approval: 'always', channelLimit: 1 },
    );
    await drain(f.engine);
    expect(f.runtime.list('approval', { runId: f.run.id }).items).toHaveLength(0);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(0);
    expect(f.queue.listRejected(f.run.id).items[0]).toMatchObject({
      reason: 'communication.count',
    });
  });
  it('resumes durable task and review context with a fresh engine object', async () => {
    const f = setup(loop);
    await f.engine.tick();
    await f.engine.tick();
    const restarted = new ExecutionEngine(f.db, {
      adapters: [fixtureAdapter(f.executor)],
      clock: () => Date.parse(timestamp),
    });
    await drain(restarted);
    expect(restarted.getRun(f.run.id).run.state).toBe('completed');
    expect(f.runtime.list('task', { runId: f.run.id }).items[0]).toMatchObject({
      state: 'completed',
      revisionCount: 1,
      completionVerdict: 'accepted',
    });
  });
  it('rejects task references from another run even when the node name matches', async () => {
    const foreignTask: { id: string | undefined } = { id: undefined };
    const f = setup(async (input) =>
      foreignTask.id && input.agent.id === 'a'
        ? result([
            { type: 'complete_task', taskId: foreignTask.id, summary: 'Cross-run acceptance' },
          ])
        : input.agent.id === 'a'
          ? result([delegate])
          : result([]),
    );
    await f.engine.tick();
    foreignTask.id = f.runtime.list('task', { runId: f.run.id }).items[0]!.id;
    const other = f.engine.startRun({ swarm: f.swarm, agents: f.agents, inputs: {} });
    await drain(f.engine);
    expect(f.queue.listRejected(other.id).items[0]).toMatchObject({ reason: 'task.unavailable' });
    expect(f.runtime.get('task', foreignTask.id)?.state).toBe('assigned');
  });
  it('safely recovers an approved message continuation after its claimed worker disappears', async () => {
    let now = Date.parse(timestamp);
    let senderCalls = 0;
    const f = setup(
      async (input) => {
        if (input.agent.id === 'a') {
          senderCalls++;
          return result([
            {
              type: 'send_message',
              recipientNodeId: 'b',
              messageType: 'conversation',
              payload: 'recover me',
            },
          ]);
        }
        return result([]);
      },
      { approval: 'always', clock: () => now },
    );
    await f.engine.tick();
    const approval = f.runtime.list('approval', { runId: f.run.id }).items[0]!;
    f.engine.resolveApproval(f.run.id, {
      approvalId: approval.id,
      fingerprint: approval.operation.fingerprint,
      decision: 'approve',
    });
    const lost = f.queue.claimNext({
      owner: 'disappeared-worker',
      now: new Date(now).toISOString(),
      leaseMs: 100,
      globalConcurrency: 4,
      kinds: ['swarm.continuation'],
    });
    expect(lost).not.toBeNull();
    now += 101;
    const restarted = new ExecutionEngine(f.db, {
      adapters: [fixtureAdapter(f.executor)],
      clock: () => now,
    });
    await drain(restarted);
    expect(senderCalls).toBe(1);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(1);
    expect(f.runtime.get('approval', approval.id)?.state).toBe('consumed');
    expect(restarted.getRun(f.run.id).run.state).toBe('completed');
  });

  it('processes inbox work after trusted completed reconciliation and never redelivers it on a later task turn', async () => {
    let attempts = 0;
    const sizes: number[] = [];
    const f = setup(async (input) => {
      if (!input.currentTask) return result([delegate]);
      if (input.agent.id === 'a') return result([{ type: 'complete_task', summary: 'Accepted' }]);
      attempts++;
      sizes.push(input.inbox.length);
      if (attempts === 1)
        throw new RuntimeExecutionError('Uncertain external outcome', {
          code: 'test.uncertain',
          retryable: false,
          outcome: 'uncertain',
        });
      return result([{ type: 'submit_result', summary: 'Confirmed submission', artifacts: [] }]);
    });
    await f.engine.tick();
    await f.engine.tick();
    const turn = f.engine.getRun(f.run.id).turns.find((item) => item.nodeId === 'b')!;
    expect(turn.state).toBe('interrupted');
    expect(f.queue.listMessages(f.run.id).items[0]?.delivery).toBe('delivered');
    f.engine.reconcile(f.run.id, { turnId: turn.id, outcome: 'completed', outputs: {} });
    expect(f.queue.listMessages(f.run.id).items[0]?.delivery).toBe('processed');
    f.engine.activate(f.run.id, {
      nodeId: 'b',
      correlationId: turn.correlationId,
      taskId: turn.taskId,
      idempotencyKey: 'continue-task-after-reconciliation',
    });
    await drain(f.engine);
    expect(sizes).toEqual([1, 0]);
    expect(f.engine.getRun(f.run.id).run.state).toBe('completed');
  });

  it('cancels outstanding delegated tasks without an accepted verdict', async () => {
    const f = setup(async () => result([delegate]));
    await f.engine.tick();
    f.engine.cancel(f.run.id);
    expect(f.runtime.list('task', { runId: f.run.id }).items[0]).toMatchObject({
      state: 'cancelled',
      completionVerdict: null,
    });
    expect(f.engine.getRun(f.run.id).run.state).toBe('cancelled');
  });
  it('resumes a paused run after approval without replaying the original model turn', async () => {
    let calls = 0;
    const f = setup(
      async (input) => {
        if (input.agent.id === 'a') {
          calls++;
          return result([
            {
              type: 'send_message',
              recipientNodeId: 'b',
              messageType: 'conversation',
              payload: 'paused',
            },
          ]);
        }
        return result([]);
      },
      { approval: 'always' },
    );
    await f.engine.tick();
    f.engine.pause(f.run.id);
    const approval = f.runtime.list('approval', { runId: f.run.id }).items[0]!;
    f.engine.resolveApproval(f.run.id, {
      approvalId: approval.id,
      fingerprint: approval.operation.fingerprint,
      decision: 'approve',
    });
    expect(f.engine.getRun(f.run.id).run.state).toBe('paused');
    f.engine.resume(f.run.id);
    await drain(f.engine);
    expect(calls).toBe(1);
    expect(f.runtime.get('approval', approval.id)?.state).toBe('consumed');
    expect(f.engine.getRun(f.run.id).run.state).toBe('completed');
  });
  it('materializes schema-valid override defaults for each fresh task and revision without autonomous turns', async () => {
    const workerInputs: RuntimeInvocation[] = [];
    const f = setup(
      async (input) => {
        if (input.agent.id === 'b') workerInputs.push(input);
        return loop(input);
      },
      {
        workerInput: {
          id: 'locale',
          name: 'Locale',
          direction: 'input',
          required: true,
          schema: { type: 'string' },
          default: 'English',
        },
        workerDefaults: { locale: 'French' },
      },
    );
    await drain(f.engine);
    expect(workerInputs.map((input) => input.inputs)).toEqual([
      { locale: 'French' },
      { locale: 'French' },
    ]);
    expect(f.engine.getRun(f.run.id).run.state).toBe('completed');
    expect((await f.engine.tick()).claimed).toBe(0);
    expect(workerInputs).toHaveLength(2);
  });
  it('keeps configured default bundles isolated for two simultaneous tasks', async () => {
    const seen: { taskId: string; inputs: unknown }[] = [];
    const f = setup(
      async (input) => {
        if (!input.currentTask)
          return result([delegate, { ...delegate, objective: 'Second independent catalog' }]);
        if (input.agent.id === 'b') {
          seen.push({ taskId: input.currentTask.id, inputs: input.inputs });
          return result([{ type: 'submit_result', summary: 'Translated', artifacts: [] }]);
        }
        return result([{ type: 'complete_task', summary: 'Accepted' }]);
      },
      {
        workerInput: {
          id: 'locale',
          name: 'Locale',
          direction: 'input',
          required: true,
          schema: { type: 'string' },
          default: 'English',
        },
      },
    );
    await drain(f.engine);
    expect(seen).toHaveLength(2);
    expect(new Set(seen.map((item) => item.taskId)).size).toBe(2);
    expect(
      seen.every((item) => JSON.stringify(item.inputs) === JSON.stringify({ locale: 'English' })),
    ).toBe(true);
    expect(f.engine.getRun(f.run.id).run.state).toBe('completed');
  });
  it('keeps a task awaiting valid typed inputs when no required default exists', async () => {
    let calls = 0;
    const f = setup(
      async (input) => {
        if (input.agent.id === 'b') calls++;
        return result([delegate]);
      },
      {
        workerInput: {
          id: 'locale',
          name: 'Locale',
          direction: 'input',
          required: true,
          schema: { type: 'string' },
        },
      },
    );
    await drain(f.engine);
    expect(calls).toBe(0);
    expect(f.runtime.list('task', { runId: f.run.id }).items[0]?.state).toBe('assigned');
    expect(f.engine.getRun(f.run.id).run.state).toBe('waiting_for_input');
  });
  it('validates configured input overrides against the declared schema', () => {
    expect(() =>
      setup(async () => result([]), {
        workerInput: {
          id: 'locale',
          name: 'Locale',
          direction: 'input',
          required: true,
          schema: { type: 'string' },
          default: 'English',
        },
        workerDefaults: { locale: 42 },
      }),
    ).toThrow();
  });
  it('audits requester acceptance before submission while rolling back an earlier valid message', async () => {
    const f = setup(async (input) => {
      if (!input.currentTask) return result([delegate]);
      if (input.agent.id === 'b')
        return result([
          { type: 'request_information', recipientNodeId: 'a', question: 'Review now?' },
        ]);
      return result([
        {
          type: 'send_message',
          recipientNodeId: 'b',
          messageType: 'conversation',
          payload: 'rolled back',
        },
        { type: 'complete_task', summary: 'Premature acceptance' },
      ]);
    });
    await drain(f.engine);
    expect(f.queue.listMessages(f.run.id).items).toHaveLength(2);
    expect(f.runtime.list('task', { runId: f.run.id }).items[0]?.state).toBe('assigned');
    expect(f.queue.listRejected(f.run.id).items[0]).toMatchObject({
      reason: 'task.invalid_transition',
    });
  });
});
