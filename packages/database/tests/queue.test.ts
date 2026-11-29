import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentSessionSchema, MessageEnvelopeSchema, SwarmRunSchema } from '@swarm-studio/domain';
import { makeAgent, makeSwarm, timestamp } from '../../domain/tests/fixtures.js';
import { openDatabase, type DatabaseContext } from '../src/connection.js';
import { ConflictError, NotFoundError } from '../src/errors.js';
import { QueueRepository, type CreateJobInput } from '../src/queue.js';
import * as schema from '../src/schema.js';

let context: DatabaseContext;
let directory: string;
let queue: QueueRepository;
function seedRun(id: string) {
  const run = SwarmRunSchema.parse({
    id,
    swarm: { definitionId: 'team', versionId: 'team-v1' },
    agentVersions: [
      { nodeId: 'worker', definition: { definitionId: 'custom', versionId: 'custom-v1' } },
    ],
    state: 'created',
    inputs: {},
    limits: {},
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  context.db
    .insert(schema.runs)
    .values({
      id,
      swarmDefinitionId: 'team',
      swarmVersionId: 'team-v1',
      state: run.state,
      createdAt: timestamp,
      updatedAt: timestamp,
      value: run,
    })
    .run();
  context.db
    .insert(schema.runAgentVersions)
    .values({ runId: id, nodeId: 'worker', definitionId: 'custom', versionId: 'custom-v1' })
    .run();
  const session = AgentSessionSchema.parse({
    id: `${id}-session`,
    runId: id,
    nodeId: 'worker',
    agentVersion: { definitionId: 'custom', versionId: 'custom-v1' },
    runtimeId: 'fixture-runtime',
    state: 'created',
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  context.db
    .insert(schema.sessions)
    .values({
      id: session.id,
      runId: id,
      nodeId: 'worker',
      definitionId: 'custom',
      versionId: 'custom-v1',
      state: session.state,
      createdAt: timestamp,
      updatedAt: timestamp,
      value: session,
    })
    .run();
}
function message(id: string, runId = 'run') {
  return MessageEnvelopeSchema.parse({
    id,
    runId,
    correlationId: 'correlation',
    sender: { kind: 'human', userId: 'local' },
    recipient: { kind: 'agent', runId, sessionId: `${runId}-session`, nodeId: 'worker' },
    type: 'conversation',
    payload: { text: 'test' },
    createdAt: timestamp,
  });
}
function job(id: string, changes: Partial<CreateJobInput> = {}): CreateJobInput {
  return {
    id,
    runId: 'run',
    kind: 'deliver',
    idempotencyKey: id,
    payload: { count: 1 },
    availableAt: timestamp,
    ...changes,
  };
}
function event(id: string, runId = 'run') {
  return {
    id,
    runId,
    correlationId: 'correlation',
    causationId: null,
    sessionId: null,
    turnId: null,
    taskId: null,
    actor: { kind: 'system' as const, componentId: 'test' },
    type: 'test.recorded',
    payload: {},
    occurredAt: timestamp,
  };
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'swarm-queue-'));
  context = openDatabase(join(directory, 'test.sqlite'));
  queue = new QueueRepository(context);
  const agent = makeAgent();
  const swarm = makeSwarm();
  context.db
    .insert(schema.agentDefinitions)
    .values({ id: agent.id, revision: 0, createdAt: timestamp, updatedAt: timestamp })
    .run();
  context.db
    .insert(schema.agentVersions)
    .values({
      definitionId: agent.id,
      versionId: agent.versionId,
      createdAt: timestamp,
      value: agent,
    })
    .run();
  context.db
    .insert(schema.swarmDefinitions)
    .values({ id: swarm.id, revision: 0, createdAt: timestamp, updatedAt: timestamp })
    .run();
  context.db
    .insert(schema.swarmVersions)
    .values({
      definitionId: swarm.id,
      versionId: swarm.versionId,
      createdAt: timestamp,
      value: swarm,
    })
    .run();
  for (const node of swarm.agentNodes)
    context.db
      .insert(schema.swarmNodes)
      .values({
        swarmDefinitionId: swarm.id,
        swarmVersionId: swarm.versionId,
        nodeId: node.id,
        kind: node.kind,
        agentDefinitionId: node.definition.definitionId,
        agentVersionId: node.definition.versionId,
        value: node,
      })
      .run();
  seedRun('run');
  seedRun('other');
});
afterEach(() => {
  context.close();
  rmSync(directory, { recursive: true, force: true });
});

describe('durable queue persistence', () => {
  it('deduplicates exact job retries and rejects changed content or IDs', () => {
    const first = queue.createJob(job('job'));
    expect(queue.createJob(job('job'))).toEqual(first);
    expect(() => queue.createJob(job('job', { payload: { count: 2 } }))).toThrow(ConflictError);
    expect(() => queue.createJob(job('different', { idempotencyKey: 'job' }))).toThrow(
      ConflictError,
    );
    expect(() => queue.createJob(job('job', { idempotencyKey: 'another' }))).toThrow(ConflictError);
    expect(queue.createJob(job('other-job', { runId: 'other', idempotencyKey: 'job' })).runId).toBe(
      'other',
    );
    expect(() => queue.createJob(job('orphan', { runId: 'missing' }))).toThrow();
  });

  it('retains jobs through reopen and lists available jobs with a stable cursor', () => {
    queue.createJob(job('b'));
    queue.createJob(job('a'));
    queue.createJob(job('future', { availableAt: '2027-01-01T00:00:00.000Z' }));
    context.close();
    context = openDatabase(join(directory, 'test.sqlite'));
    queue = new QueueRepository(context);
    expect(queue.getJob('a').payload).toEqual({ count: 1 });
    expect(
      queue.listPendingJobs({ availableAt: timestamp, limit: 1 }).map((item) => item.id),
    ).toEqual(['a']);
    expect(
      queue
        .listPendingJobs({ availableAt: timestamp, after: { availableAt: timestamp, id: 'a' } })
        .map((item) => item.id),
    ).toEqual(['b']);
  });

  it('atomically persists a message and its activation job, including failures and outer rollback', () => {
    const routed = message('message');
    const activation = job('activation', { sessionId: 'run-session', messageId: routed.id });
    expect(queue.routeMessageWithJob(routed, activation).job?.state).toBe('queued');
    expect(queue.routeMessageWithJob(routed, activation).message).toEqual(routed);
    expect(() => queue.routeMessageWithJob({ ...routed, payload: 'changed' }, activation)).toThrow(
      ConflictError,
    );
    expect(() =>
      queue.routeMessageWithJob(
        message('rollback'),
        job('invalid', { messageId: 'rollback', sessionId: 'missing' }),
      ),
    ).toThrow();
    expect(() => queue.getMessage('rollback')).toThrow(NotFoundError);
    expect(() =>
      context.transaction(() => {
        queue.routeMessageWithJob(
          message('outer'),
          job('outer-job', { messageId: 'outer', sessionId: 'run-session' }),
        );
        queue.appendEvent(event('outer-event'));
        throw new Error('abort');
      }),
    ).toThrow('abort');
    expect(() => queue.getMessage('outer')).toThrow(NotFoundError);
    expect(() => queue.getJob('outer-job')).toThrow(NotFoundError);
    expect(queue.listEvents('run').items).toEqual([]);
  });

  it('rejects spoofed or cross-run identities and paginates tied message timestamps', () => {
    const spoof = message('spoof');
    spoof.recipient.nodeId = 'other-node';
    expect(() => queue.routeMessageWithJob(spoof)).toThrow(ConflictError);
    for (const id of ['c', 'a', 'b']) queue.routeMessageWithJob(message(id));
    queue.routeMessageWithJob(message('other', 'other'));
    const first = queue.listMessages('run', { limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual(['a', 'b']);
    expect(
      queue
        .listMessages('run', { after: first.nextCursor!, limit: 2 })
        .items.map((item) => item.id),
    ).toEqual(['c']);
    expect(queue.listMessages('run', { sessionId: 'other-session' }).items).toEqual([]);
    expect(() => queue.listMessages('run', { limit: 0 })).toThrow();
  });

  it('normalizes sortable UTC timestamps and compares JSON payloads by value', () => {
    const first = queue.createJob(
      job('normalized', {
        availableAt: '2026-11-28T20:00:00Z',
        payload: { a: 1, b: 2 },
      }),
    );
    expect(first.availableAt).toBe(timestamp);
    expect(queue.createJob(job('normalized', { payload: { b: 2, a: 1 } }))).toEqual(first);
    queue.routeMessageWithJob({
      ...message('normalized-message'),
      createdAt: '2026-11-28T20:00:00Z',
    });
    expect(queue.listMessages('run').items[0]?.createdAt).toBe(timestamp);
    expect(() => queue.createJob(job('invalid-turn', { turnId: 'missing' }))).toThrow();
    expect(() =>
      queue.appendEvent({
        ...event('spoofed-actor'),
        actor: {
          kind: 'agent',
          runId: 'run',
          sessionId: 'run-session',
          nodeId: 'wrong-node',
        },
      }),
    ).toThrow(ConflictError);
  });

  it('allocates monotonic per-run event sequences and protects the append-only journal', () => {
    expect(queue.appendEvent(event('one')).sequence).toBe(1);
    expect(() => queue.appendEvent({ ...event('invalid'), sessionId: 'missing' })).toThrow();
    expect(queue.appendEvent(event('two')).sequence).toBe(2);
    expect(queue.appendEvent(event('other', 'other')).sequence).toBe(1);
    const first = queue.listEvents('run', { limit: 1 });
    expect(first.nextCursor).toBe(1);
    expect(
      queue
        .listEvents('run', { afterSequence: first.nextCursor! })
        .items.map((item) => item.sequence),
    ).toEqual([2]);
    expect(() =>
      context.sqlite.prepare('UPDATE events SET type = ? WHERE id = ?').run('altered', 'one'),
    ).toThrow();
    expect(() => context.sqlite.prepare('DELETE FROM events WHERE id = ?').run('one')).toThrow();
    expect(() =>
      context.sqlite
        .prepare("INSERT OR REPLACE INTO events SELECT * FROM events WHERE id = 'one'")
        .run(),
    ).toThrow();
  });
});
