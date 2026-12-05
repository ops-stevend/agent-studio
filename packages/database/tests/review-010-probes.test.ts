import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentSessionSchema, MessageEnvelopeSchema, SwarmRunSchema } from '@swarm-studio/domain';
import { makeAgent, makeSwarm, timestamp } from '../../domain/tests/fixtures.js';
import { openDatabase, type DatabaseContext } from '../src/connection.js';
import { ConflictError } from '../src/errors.js';
import { QueueRepository, type CreateJobInput } from '../src/queue.js';
import * as schema from '../src/schema.js';
import { RuntimeRepository } from '../src/runtime.js';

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

describe('independent SWARM-010 persistence probes', () => {
  function createTurn(id: string, correlationId: string) {
    return new RuntimeRepository(context).createTurn({
      id,
      runId: 'run',
      sessionId: 'run-session',
      nodeId: 'worker',
      sequence: 1,
      state: 'queued',
      correlationId,
      inputs: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }
  it('protects accepted sequence and correlation at SQL boundary', () => {
    queue.routeMessageWithJob(message('accepted'));
    createTurn('wrong-correlation', 'different');
    for (const sql of [
      "UPDATE message_inbox SET sequence=8 WHERE message_id='accepted'",
      "UPDATE message_inbox SET assigned_turn_id='wrong-correlation' WHERE message_id='accepted'",
      "DELETE FROM message_inbox WHERE message_id='accepted'",
      "INSERT OR REPLACE INTO message_inbox SELECT * FROM message_inbox WHERE message_id='accepted'",
    ])
      expect(() => context.sqlite.prepare(sql).run()).toThrow();
    expect(queue.listInbox('run', 'run-session').items[0]).toMatchObject({
      sequence: 1,
      assignedTurnId: null,
    });
    expect(context.sqlite.pragma('foreign_key_check')).toEqual([]);
  });
  it('retains pending inbox when fenced transaction throws after writes', () => {
    const runtime = new RuntimeRepository(context);
    const run = runtime.getVersioned('swarm_run', 'run')!;
    runtime.update('swarm_run', { ...run.value, state: 'queued' }, run.revision);
    queue.routeMessageWithJob(message('inbound'));
    createTurn('turn', 'correlation');
    queue.assignInboxToTurn('turn', { now: timestamp });
    queue.createJob(job('lease', { turnId: 'turn', sessionId: 'run-session' }));
    const lease = queue.claimNext({
      owner: 'review',
      now: timestamp,
      leaseMs: 1000,
      globalConcurrency: 1,
    })!;
    expect(() =>
      queue.commitLease(lease, timestamp, () => {
        queue.routeMessageWithJob(message('rolled-back-effect'));
        throw new Error('later validation denied');
      }),
    ).toThrow('later validation denied');
    expect(queue.listMessages('run').items.map((item) => item.id)).toEqual(['inbound']);
    expect(queue.getMessage('inbound').delivery).toBe('delivered');
    expect(queue.getJob('lease').state).toBe('running');
    queue.failLease(lease, timestamp, 'failed');
    expect(queue.listInbox('run', 'run-session').items[0]?.assignedTurnId).toBeNull();
  });
  it('preserves task compare-and-swap and requester pin across independent connections', () => {
    const runtime = new RuntimeRepository(context);
    const task = runtime.createTask({
      id: 'task',
      runId: 'run',
      objective: 'Review',
      requirements: [],
      acceptanceCriteria: [],
      requestingIdentity: { kind: 'human', userId: 'local' },
      assignedAgent: null,
      state: 'queued',
      limits: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    const other = openDatabase(context.path);
    try {
      const competing = new RuntimeRepository(other);
      const stale = competing.getVersioned('task', 'task')!;
      runtime.update('task', { ...task, state: 'assigned' }, 0);
      expect(() =>
        competing.update('task', { ...stale.value, state: 'failed' }, stale.revision),
      ).toThrow(ConflictError);
      const current = competing.getVersioned('task', 'task')!;
      expect(() =>
        competing.update(
          'task',
          { ...current.value, requestingIdentity: { kind: 'human', userId: 'forged' } },
          current.revision,
        ),
      ).toThrow('pinned');
      expect(competing.getVersioned('task', 'task')?.revision).toBe(1);
    } finally {
      other.close();
    }
  });
});
