import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createRunSnapshot } from '@swarm-studio/domain';
import { openDatabase, type DatabaseContext } from '../src/connection.js';
import { QueueRepository } from '../src/queue.js';
import { ExecutionStore } from '../src/execution-store.js';
import { seed, timestamp } from './fixtures.js';

let context: DatabaseContext;
let directory: string;
let queue: QueueRepository;
let fixture: ReturnType<typeof seed>;
const later = '2026-11-28T20:00:01.000Z';
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'swarm-durable-'));
  context = openDatabase(join(directory, 'test.sqlite'));
  fixture = seed(context);
  fixture.runtime.update('swarm_run', { ...fixture.run, state: 'queued' }, 0);
  queue = new QueueRepository(context);
});
afterEach(() => {
  context.close();
  rmSync(directory, { recursive: true, force: true });
});
function job(id: string, runId = 'run-a', sessionId: string | null = null, maxAttempts = 3) {
  return queue.createJob({
    id,
    runId,
    sessionId,
    kind: 'test',
    payload: { id },
    idempotencyKey: id,
    availableAt: timestamp,
    maxAttempts,
  });
}
function claim(owner = 'owner', globalConcurrency = 4) {
  return queue.claimNext({ owner, now: timestamp, leaseMs: 1000, globalConcurrency });
}
function checkpoint() {
  const snapshot = createRunSnapshot(fixture.definitions.getSwarmVersion('team', 'team-v1'), [
    fixture.definitions.getAgentVersion('worker', 'worker-v1'),
  ]);
  const store = new ExecutionStore(context);
  store.create({ runId: 'run-a', snapshot, state: { count: 0 }, now: timestamp });
  return store;
}
it('fences separate connections, counts global/session slots, and revokes cancellation', () => {
  job('one', 'run-a', 'session-a');
  job('two', 'run-a', 'session-a');
  job('three');
  const first = claim()!;
  const secondContext = openDatabase(context.path);
  try {
    const second = new QueueRepository(secondContext);
    expect(
      second.claimNext({ owner: 'other', now: timestamp, leaseMs: 1000, globalConcurrency: 1 }),
    ).toBeNull();
    const independent = second.claimNext({
      owner: 'other',
      now: timestamp,
      leaseMs: 1000,
      globalConcurrency: 4,
    })!;
    expect(independent.job.id).toBe('three');
    expect(claim()).toBeNull();
    expect(queue.cancelRunJobs('run-a', timestamp)).toBe(3);
    expect(() => queue.commitLease(first, timestamp, () => {})).toThrow('revoked');
    expect(queue.heartbeat(independent, timestamp, 1000)).toBe(false);
  } finally {
    secondContext.close();
  }
});
it('rolls checkpoint/delivery writes back with failed completion and rejects async effects', () => {
  const store = checkpoint();
  job('one');
  const lease = claim()!;
  expect(() =>
    queue.commitLease(lease, timestamp, () => {
      store.update('run-a', { count: 1 }, 0, timestamp);
      queue.recordDelivery('run-a', 'delivery', { a: 1 }, timestamp);
      throw new Error('routing invalid');
    }),
  ).toThrow('routing invalid');
  expect(store.get('run-a')!.state).toEqual({ count: 0 });
  expect(queue.recordDelivery('run-a', 'delivery', { a: 1 }, timestamp)).toBe(true);
  expect(() => queue.commitLease(lease, timestamp, async () => 1)).toThrow('synchronous');
  queue.commitLease(lease, timestamp, () => store.update('run-a', { count: 1 }, 0, timestamp));
  expect(queue.getJob('one').state).toBe('completed');
  expect(() =>
    queue.commitLease(lease, timestamp, () => store.update('run-a', { count: 2 }, 1, timestamp)),
  ).toThrow('revoked');
  expect(queue.recordDelivery('run-a', 'delivery', { a: 1 }, timestamp)).toBe(false);
  expect(() => queue.recordDelivery('run-a', 'delivery', { a: 2 }, timestamp)).toThrow('different');
});
it('expires at deadline, keeps uncertain work interrupted after restart, and fences old workers', () => {
  job('one');
  const lease = claim()!;
  expect(queue.heartbeat(lease, later, 1000)).toBe(false);
  expect(() => queue.commitLease(lease, later, () => {})).toThrow('expired');
  context.close();
  context = openDatabase(join(directory, 'test.sqlite'));
  queue = new QueueRepository(context);
  expect(claim()).toBeNull(); // still occupies a slot until explicitly interrupted
  expect(queue.interruptExpired(later).map((entry) => entry.id)).toEqual(['one']);
  expect(queue.getJob('one').state).toBe('interrupted');
  expect(
    queue.claimNext({ owner: 'new', now: later, leaseMs: 1000, globalConcurrency: 4 }),
  ).toBeNull();
  queue.requeueInterrupted('one', { now: later, availableAt: later });
  const next = queue.claimNext({
    owner: 'owner',
    now: later,
    leaseMs: 1000,
    globalConcurrency: 4,
  })!;
  expect(next.generation).toBeGreaterThan(lease.generation);
  expect(() => queue.commitLease(lease, timestamp, () => {})).toThrow('revoked');
});
it('persists fair run ordering even when dispatch timestamps are identical', () => {
  fixture.runtime.createRun({ ...fixture.run, id: 'run-b', state: 'queued' });
  job('a1');
  job('a2');
  job('b1', 'run-b');
  job('b2', 'run-b');
  const first = claim()!;
  expect(first.job.runId).toBe('run-a');
  queue.commitLease(first, timestamp, () => {});
  context.close();
  context = openDatabase(join(directory, 'test.sqlite'));
  queue = new QueueRepository(context);
  const second = claim()!;
  expect(second.job.runId).toBe('run-b');
  queue.commitLease(second, timestamp, () => {});
  expect(claim()!.job.runId).toBe('run-a');
});
it('enforces bounded delayed retries and per-run concurrency', () => {
  const current = fixture.runtime.getVersioned('swarm_run', 'run-a')!;
  // Run limits are pinned, so use its existing default of four slots.
  expect(current.value.limits.maxConcurrency).toBe(4);
  for (let i = 0; i < 5; i++) job(`job-${i}`);
  const leases = Array.from({ length: 4 }, () => claim()!);
  expect(claim()).toBeNull();
  queue.retryLease(leases[0]!, {
    now: timestamp,
    availableAt: later,
    reason: 'known safe failure',
  });
  expect(queue.getJob(leases[0]!.job.id).state).toBe('queued');
  const fifth = claim()!;
  queue.failLease(fifth, timestamp, 'terminal failure');
  expect(claim()).toBeNull();
  expect(
    queue.claimNext({ owner: 'new', now: later, leaseMs: 1000, globalConcurrency: 10 })!.job.id,
  ).toBe('job-0');
});
it('persists immutable snapshots, fresh state, and optimistic checkpoint revisions', () => {
  const store = checkpoint();
  expect(() => store.update('run-a', { count: 2 }, 4, timestamp)).toThrow('Stale');
  store.update('run-a', { count: 1 }, 0, timestamp);
  expect(() =>
    context.sqlite
      .prepare("UPDATE execution_states SET snapshot = '{}' WHERE run_id = 'run-a'")
      .run(),
  ).toThrow('immutable');
  const copy = store.get('run-a')!;
  copy.state.count = 99;
  expect(store.get('run-a')!.state.count).toBe(1);
  context.close();
  context = openDatabase(join(directory, 'test.sqlite'));
  expect(new ExecutionStore(context).list()[0]!.revision).toBe(1);
});

it('extends live leases, filters kinds and refuses exhausted retries', () => {
  job('one', 'run-a', null, 1);
  expect(
    queue.claimNext({
      owner: 'owner',
      now: timestamp,
      leaseMs: 1000,
      globalConcurrency: 4,
      kinds: ['other'],
    }),
  ).toBeNull();
  const lease = claim()!;
  expect(queue.heartbeat(lease, timestamp, 2000)).toBe(true);
  expect(queue.interruptExpired(later)).toEqual([]);
  expect(() =>
    queue.retryLease(lease, { now: later, availableAt: later, reason: 'safe failure' }),
  ).toThrow('exhausted');
  queue.failLease(lease, later, 'safe failure');
  expect(queue.getJob('one').lastError).toBe('safe failure');
});

it('drains active work while pausing but does not claim further work', () => {
  job('one');
  job('two');
  const lease = claim()!;
  const queued = fixture.runtime.getVersioned('swarm_run', 'run-a')!;
  fixture.runtime.update('swarm_run', { ...queued.value, state: 'running' }, queued.revision);
  const running = fixture.runtime.getVersioned('swarm_run', 'run-a')!;
  fixture.runtime.update('swarm_run', { ...running.value, state: 'pausing' }, running.revision);
  expect(claim()).toBeNull();
  queue.commitLease(lease, timestamp, () => {});
  expect(queue.getJob('one').state).toBe('completed');
});

it('claims session turns in durable sequence and blocks later turns behind backoff', () => {
  for (const [id, sequence] of [
    ['turn-first', 1],
    ['turn-second', 2],
  ] as const) {
    fixture.runtime.createTurn({
      id,
      sequence,
      runId: 'run-a',
      sessionId: 'session-a',
      nodeId: 'node-a',
      correlationId: id,
      state: 'queued',
      inputs: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }
  for (const [id, turnId] of [
    ['z-first-job', 'turn-first'],
    ['a-second-job', 'turn-second'],
  ] as const) {
    queue.createJob({
      id,
      turnId,
      runId: 'run-a',
      sessionId: 'session-a',
      kind: 'test',
      payload: {},
      idempotencyKey: id,
      availableAt: timestamp,
    });
  }
  const first = claim()!;
  expect(first.job.id).toBe('z-first-job');
  const turn = fixture.runtime.getVersioned('agent_turn', 'turn-first')!;
  fixture.runtime.update('agent_turn', { ...turn.value, state: 'running' }, turn.revision);
  queue.retryLease(first, { now: timestamp, availableAt: later, reason: 'safe failure' });
  expect(claim()).toBeNull();
  const retry = queue.claimNext({
    owner: 'retry',
    now: later,
    leaseMs: 1000,
    globalConcurrency: 4,
  })!;
  expect(retry.job.id).toBe('z-first-job');
  queue.commitLease(retry, later, () => {
    const running = fixture.runtime.getVersioned('agent_turn', 'turn-first')!;
    fixture.runtime.update(
      'agent_turn',
      { ...running.value, state: 'completed' },
      running.revision,
    );
  });
  expect(
    queue.claimNext({ owner: 'next', now: later, leaseMs: 1000, globalConcurrency: 4 })!.job.id,
  ).toBe('a-second-job');
});

it('resolves interrupted queue outcomes without allowing completed jobs to reopen', () => {
  job('uncertain');
  const lease = claim()!;
  queue.interruptExpired(later);
  queue.reconcileJob('uncertain', later, 'completed');
  expect(queue.getJob('uncertain').state).toBe('completed');
  expect(() => queue.reconcileJob('uncertain', later, 'failed')).toThrow('reconciliation');
  expect(() => queue.commitLease(lease, timestamp, () => {})).toThrow('revoked');
  expect(queue.interruptExpired(later)).toEqual([]);
});

it('deduplicates reordered Unicode keys without locale collation equivalence', () => {
  const original = { é: 1, é: 2 };
  const reordered = { é: 2, é: 1 };
  const [first, second] = Object.keys(original);
  expect(first).not.toBe(second);
  expect(first!.localeCompare(second!)).toBe(0);
  expect(queue.recordDelivery('run-a', 'unicode', original, timestamp)).toBe(true);
  expect(queue.recordDelivery('run-a', 'unicode', reordered, timestamp)).toBe(false);
  const input = {
    id: 'unicode-job',
    runId: 'run-a',
    kind: 'test',
    idempotencyKey: 'unicode-job',
    availableAt: timestamp,
    payload: original,
  };
  queue.createJob(input);
  expect(queue.createJob({ ...input, payload: reordered }).id).toBe('unicode-job');
  expect(() => queue.recordDelivery('run-a', 'unicode', { é: 2, é: 1 }, timestamp)).toThrow(
    'different content',
  );
});

it('matches published snapshots with reordered Unicode config keys', () => {
  fixture.definitions.createAgent({
    id: 'unicode-agent',
    state: 'draft',
    name: 'Unicode',
    systemInstructions: 'Test',
    runtime: { runtimeId: 'test-only', config: { é: 1, é: 2 } },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  const agent = fixture.definitions.publishAgent('unicode-agent', 0, 'unicode-agent-v1');
  fixture.definitions.createSwarm({
    id: 'unicode-team',
    state: 'draft',
    name: 'Unicode team',
    agentNodes: [
      {
        id: 'unicode-node',
        kind: 'agent',
        definition: { definitionId: agent.id, versionId: agent.versionId },
      },
    ],
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  const swarm = fixture.definitions.publishSwarm('unicode-team', 0, 'unicode-team-v1');
  fixture.runtime.createRun({
    ...fixture.run,
    id: 'unicode-run',
    swarm: { definitionId: swarm.id, versionId: swarm.versionId },
    agentVersions: [
      {
        nodeId: 'unicode-node',
        definition: { definitionId: agent.id, versionId: agent.versionId },
      },
    ],
  });
  const snapshot = createRunSnapshot(swarm, [
    { ...agent, runtime: { ...agent.runtime, config: { é: 2, é: 1 } } },
  ]);
  expect(
    new ExecutionStore(context).create({
      runId: 'unicode-run',
      snapshot,
      state: {},
      now: timestamp,
    }).snapshot.agents[0]!.runtime.config,
  ).toEqual(agent.runtime.config);
});
