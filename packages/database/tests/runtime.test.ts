import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseContext } from '../src/connection.js';
import { ConflictError } from '../src/errors.js';
import { RuntimeRepository } from '../src/runtime.js';
import { seed, timestamp } from './fixtures.js';

describe('runtime record durability and integrity', () => {
  let directory: string;
  let context: DatabaseContext;
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'swarm-runtime-'));
    context = openDatabase(join(directory, 'studio.sqlite'));
  });
  afterEach(() => {
    context.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it('retains exact published run/session pins across source edits, archive, and restart', () => {
    const { runtime, definitions, run } = seed(context);
    const draft = definitions.editPublishedAgent('worker', 'worker-v1');
    if (draft.state !== 'draft') throw new Error('Expected editable draft');
    definitions.updateAgent({ ...draft, systemInstructions: 'New instructions' }, draft.revision);
    definitions.publishAgent('worker', draft.revision + 1, 'worker-v2');
    definitions.archiveAgent('worker', definitions.getAgentRecord('worker').revision);
    expect(runtime.get('swarm_run', run.id)?.agentVersions[0]!.definition.versionId).toBe(
      'worker-v1',
    );
    const path = context.path;
    context.close();
    context = openDatabase(path);
    expect(
      new RuntimeRepository(context).get('agent_session', 'session-a')?.agentVersion.versionId,
    ).toBe('worker-v1');
    expect(() =>
      context.sqlite.prepare("UPDATE run_agent_versions SET version_id = 'worker-v2'").run(),
    ).toThrow();
    expect(() =>
      context.sqlite.prepare("UPDATE runs SET swarm_version_id = 'other'").run(),
    ).toThrow();
    expect(() =>
      context.sqlite
        .prepare(
          "UPDATE runs SET value = json_set(value, '$.swarm.versionId', 'missing-version') WHERE id = ?",
        )
        .run(run.id),
    ).toThrow();
    expect(() =>
      context.sqlite
        .prepare(
          "UPDATE runs SET value = json_set(value, '$.agentVersions[0].definition.versionId', 'missing-version') WHERE id = ?",
        )
        .run(run.id),
    ).toThrow();
  });

  it('detects stale execution updates from two connections and rejects illegal transitions/pin changes', () => {
    const { runtime, run } = seed(context);
    const other = openDatabase(context.path);
    try {
      const second = new RuntimeRepository(other);
      const stale = second.getVersioned('swarm_run', run.id)!;
      expect(() => runtime.update('swarm_run', { ...run, state: 'completed' }, 0)).toThrow(
        'Illegal run',
      );
      expect(runtime.update('swarm_run', { ...run, state: 'queued' }, 0).revision).toBe(1);
      expect(() =>
        second.update('swarm_run', { ...stale.value, state: 'queued' }, stale.revision),
      ).toThrow(ConflictError);
      const latest = runtime.getVersioned('swarm_run', run.id)!;
      expect(() =>
        runtime.update(
          'swarm_run',
          { ...latest.value, inputs: { changed: true } },
          latest.revision,
        ),
      ).toThrow('pinned execution');
    } finally {
      other.close();
    }
  });

  it('rejects missing and cross-run references and mismatched stored identities', () => {
    const { runtime, run, session } = seed(context);
    runtime.createRun({ ...run, id: 'run-b' });
    expect(() =>
      runtime.createTurn({
        id: 'bad-turn',
        runId: 'run-b',
        sessionId: session.id,
        nodeId: session.nodeId,
        sequence: 1,
        state: 'queued',
        correlationId: 'correlation',
        inputs: {},
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
    ).toThrow();
    expect(() =>
      runtime.createSession({ ...session, id: 'missing-session', runId: 'missing-run' }),
    ).toThrow();
    expect(() => runtime.createRun({ ...run, id: 'bad-run', agentVersions: [] })).toThrow(
      'Missing published',
    );
    expect(() =>
      runtime.createTask({
        id: 'bad-task',
        runId: 'run-b',
        objective: 'Task',
        requirements: [],
        acceptanceCriteria: [],
        assignedAgent: null,
        requestingIdentity: {
          kind: 'agent',
          runId: 'run-b',
          sessionId: session.id,
          nodeId: 'node-a',
        },
        state: 'queued',
        limits: {},
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
    ).toThrow('persisted session');
    expect(context.sqlite.pragma('foreign_key_check')).toEqual([]);
  });

  it('persists every execution record family and rolls back multi-record writes', () => {
    const { runtime, session } = seed(context);
    const identity = {
      kind: 'agent',
      runId: 'run-a',
      sessionId: session.id,
      nodeId: session.nodeId,
    };
    const task = runtime.createTask({
      id: 'task-a',
      runId: 'run-a',
      objective: 'Task',
      requirements: ['Requirement'],
      acceptanceCriteria: ['Criterion'],
      assignedAgent: identity,
      requestingIdentity: { kind: 'human', userId: 'owner' },
      state: 'assigned',
      limits: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    const turn = runtime.createTurn({
      id: 'turn-a',
      runId: 'run-a',
      sessionId: session.id,
      nodeId: session.nodeId,
      taskId: task.id,
      sequence: 1,
      state: 'queued',
      correlationId: 'correlation',
      inputs: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    const artifact = {
      id: 'artifact-a',
      runId: 'run-a',
      taskId: task.id,
      sessionId: session.id,
      producer: identity,
      name: 'Report',
      description: '',
      mimeType: 'text/plain',
      sizeBytes: 3,
      checksum: 'a'.repeat(64),
      storage: { kind: 'managed', objectId: 'object-a' },
      createdAt: timestamp,
    };
    runtime.createArtifact(artifact);
    runtime.createApproval({
      id: 'approval-a',
      runId: 'run-a',
      taskId: task.id,
      requester: identity,
      source: 'tool',
      operation: { id: 'operation-a', kind: 'write', parameters: {}, fingerprint: 'a'.repeat(64) },
      reason: 'Review write',
      createdAt: timestamp,
      expiresAt: null,
      onExpiry: 'reject',
      state: 'pending',
    });
    runtime.createToolInvocation({
      id: 'tool-a',
      runId: 'run-a',
      sessionId: session.id,
      turnId: turn.id,
      taskId: task.id,
      toolId: 'write-artifact',
      toolVersion: '1',
      arguments: {},
      approvalRequestId: 'approval-a',
      idempotencyKey: 'tool-once',
      state: 'awaiting_approval',
      result: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    runtime.createUsage({
      id: 'usage-a',
      runId: 'run-a',
      sessionId: session.id,
      turnId: turn.id,
      toolInvocationId: 'tool-a',
      runtimeId: 'test-only',
      inputTokens: { status: 'actual', value: 0 },
      outputTokens: { status: 'unavailable', value: null },
      costUsd: { status: 'estimated', value: 0.01 },
      recordedAt: timestamp,
    });
    for (const [kind, id] of [
      ['task', 'task-a'],
      ['agent_turn', 'turn-a'],
      ['artifact', 'artifact-a'],
      ['approval', 'approval-a'],
      ['tool_invocation', 'tool-a'],
      ['usage_record', 'usage-a'],
    ] as const)
      expect(runtime.get(kind, id)?.id).toBe(id);
    expect(() =>
      context.transaction(() => {
        runtime.createArtifact({ ...artifact, id: 'rollback-artifact' });
        runtime.update('agent_session', { ...session, state: 'ready' }, 0);
        throw new Error('rollback');
      }),
    ).toThrow('rollback');
    expect(runtime.get('artifact', 'rollback-artifact')).toBeUndefined();
    expect(runtime.getVersioned('agent_session', session.id)?.revision).toBe(0);
  });

  it('paginates run history without duplicates and preserves scopes', () => {
    const { runtime, run } = seed(context);
    runtime.createRun({ ...run, id: 'run-b' });
    runtime.createRun({ ...run, id: 'run-c' });
    const first = runtime.list('swarm_run', { limit: 2 });
    const second = runtime.list('swarm_run', { limit: 2, cursor: first.nextCursor! });
    expect([...first.items, ...second.items].map((value) => value.id)).toEqual([
      'run-a',
      'run-b',
      'run-c',
    ]);
    expect(second.nextCursor).toBeNull();
    expect(runtime.list('agent_session', { runId: 'run-b' }).items).toEqual([]);
  });

  it('orders UTC history consistently when callers use seconds and milliseconds', () => {
    const { runtime, run } = seed(context);
    runtime.createRun({ ...run, id: 'first', createdAt: '2026-11-28T19:00:00Z' });
    runtime.createRun({ ...run, id: 'second', createdAt: '2026-11-28T19:00:00.001Z' });
    expect(runtime.list('swarm_run', { limit: 2 }).items.map((value) => value.id)).toEqual([
      'first',
      'second',
    ]);
  });
  it('enforces requester and assignee authority, legal task transitions and exact bounded revision increments', () => {
    const { runtime, session } = seed(context);
    const identity = {
      kind: 'agent',
      runId: 'run-a',
      sessionId: session.id,
      nodeId: session.nodeId,
    };
    const task = runtime.createTask({
      id: 'review-task',
      runId: 'run-a',
      objective: 'Review',
      requirements: [],
      acceptanceCriteria: [],
      assignedAgent: identity,
      requestingIdentity: { kind: 'human', userId: 'owner' },
      state: 'assigned',
      limits: { maxRevisions: 1 },
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    expect(() =>
      runtime.update('task', { ...task, state: 'completed', completionVerdict: 'accepted' }, 0),
    ).toThrow('Illegal task');
    expect(() =>
      runtime.update(
        'task',
        { ...task, requestingIdentity: { kind: 'human', userId: 'imposter' } },
        0,
      ),
    ).toThrow('pinned execution');
    expect(() => runtime.update('task', { ...task, assignedAgent: null }, 0)).toThrow(
      'cannot change',
    );
    expect(() => runtime.update('task', { ...task, revisionCount: 1 }, 0)).toThrow(
      'review revision',
    );
    const review = runtime.update('task', { ...task, state: 'awaiting_review' }, 0);
    expect(() =>
      runtime.update('task', { ...review.value, state: 'revision_requested' }, review.revision),
    ).toThrow('increment');
    const revision = runtime.update(
      'task',
      { ...review.value, state: 'revision_requested', revisionCount: 1 },
      review.revision,
    );
    expect(() =>
      runtime.update('task', { ...review.value, state: 'failed' }, review.revision),
    ).toThrow(ConflictError);
    const repeated = runtime.update(
      'task',
      { ...revision.value, state: 'awaiting_review' },
      revision.revision,
    );
    expect(() =>
      runtime.update(
        'task',
        { ...repeated.value, state: 'revision_requested', revisionCount: 2 },
        repeated.revision,
      ),
    ).toThrow('limit exceeded');
    expect(
      runtime.update(
        'task',
        { ...repeated.value, state: 'completed', completionVerdict: 'accepted' },
        repeated.revision,
      ).value.state,
    ).toBe('completed');
  });

  it('rejects foreign parent/artifact references and unauthenticated reviewer changes without overwriting history', () => {
    const { runtime, run, session } = seed(context);
    runtime.createRun({ ...run, id: 'run-b' });
    const task = runtime.createTask({
      id: 'parent',
      runId: 'run-b',
      objective: 'Other run',
      requirements: [],
      acceptanceCriteria: [],
      assignedAgent: null,
      requestingIdentity: { kind: 'human', userId: 'owner' },
      state: 'queued',
      limits: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    expect(() =>
      runtime.createTask({ ...task, id: 'child', runId: 'run-a', parentTaskId: task.id }),
    ).toThrow('same run');
    const local = runtime.createTask({
      ...task,
      id: 'local',
      runId: 'run-a',
      state: 'assigned',
      assignedAgent: {
        kind: 'agent',
        runId: 'run-a',
        sessionId: session.id,
        nodeId: session.nodeId,
      },
    });
    const artifact = runtime.createArtifact({
      id: 'foreign-artifact',
      runId: 'run-b',
      taskId: task.id,
      sessionId: null,
      producer: { kind: 'human', userId: 'owner' },
      name: 'Other report',
      description: '',
      mimeType: 'text/plain',
      sizeBytes: 1,
      checksum: 'a'.repeat(64),
      storage: { kind: 'managed', objectId: 'object' },
      createdAt: timestamp,
    });
    expect(() =>
      runtime.update(
        'task',
        {
          ...local,
          artifacts: [
            { artifactId: artifact.id, mimeType: artifact.mimeType, checksum: artifact.checksum },
          ],
        },
        0,
      ),
    ).toThrow('same run');
    const finding = {
      id: 'finding',
      reviewer: { kind: 'human', userId: 'imposter' },
      severity: 'error',
      description: 'Untrusted review',
      artifactId: null,
      createdAt: timestamp,
    };
    expect(() => runtime.update('task', { ...local, reviewFindings: [finding] }, 0)).toThrow(
      'original requester',
    );
    const valid = runtime.update(
      'task',
      { ...local, reviewFindings: [{ ...finding, reviewer: local.requestingIdentity }] },
      0,
    );
    expect(() =>
      runtime.update('task', { ...valid.value, reviewFindings: [] }, valid.revision),
    ).toThrow('cannot be changed');
    expect(runtime.getVersioned('task', local.id)?.revision).toBe(1);
  });
});
