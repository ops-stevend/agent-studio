import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  IdSchema,
  createRunSnapshot,
  parseEntity,
  transitionRunState,
  transitionAgentSessionState,
  transitionAgentTurnState,
  transitionTaskState,
  type EntityByKind,
  type ExecutionIdentity,
} from '@swarm-studio/domain';
import { z } from 'zod';

import type { DatabaseContext } from './connection.js';
import { ConflictError, NotFoundError, ValidationError } from './errors.js';
import * as schema from './schema.js';

const tables = {
  swarm_run: 'runs',
  agent_session: 'sessions',
  agent_turn: 'turns',
  task: 'tasks',
  artifact: 'artifacts',
  approval: 'approvals',
  tool_invocation: 'tool_invocations',
  usage_record: 'usage_records',
} as const;
export type RuntimeEntityKind = keyof typeof tables;
type MutableKind = Exclude<RuntimeEntityKind, 'artifact' | 'usage_record'>;
export interface PageOptions {
  limit?: number;
  cursor?: string;
}
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
export interface VersionedRecord<T> {
  value: T;
  revision: number;
}
const CursorSchema = z.strictObject({ timestamp: z.iso.datetime(), id: IdSchema });

export class RuntimeRepository {
  constructor(private readonly context: DatabaseContext) {}

  get<K extends RuntimeEntityKind>(kind: K, id: string): EntityByKind[K] | undefined {
    IdSchema.parse(id);
    const row = this.context.sqlite
      .prepare(`SELECT value FROM ${tables[kind]} WHERE id = ?`)
      .get(id) as { value: string } | undefined;
    return row ? parseEntity(kind, JSON.parse(row.value)) : undefined;
  }

  getVersioned<K extends MutableKind>(
    kind: K,
    id: string,
  ): VersionedRecord<EntityByKind[K]> | undefined {
    IdSchema.parse(id);
    const row = this.context.sqlite
      .prepare(`SELECT value, revision FROM ${tables[kind]} WHERE id = ?`)
      .get(id) as { value: string; revision: number } | undefined;
    return row
      ? { value: parseEntity(kind, JSON.parse(row.value)), revision: row.revision }
      : undefined;
  }

  private identity(identity: ExecutionIdentity): void {
    if (identity.kind !== 'agent') return;
    const session = this.get('agent_session', identity.sessionId);
    if (!session || session.runId !== identity.runId || session.nodeId !== identity.nodeId)
      throw new ValidationError('Agent identity does not match a persisted session');
  }

  createRun(input: unknown, options: { workspaceId?: string; parentRunId?: string } = {}) {
    const value = parseEntity('swarm_run', input);
    return this.context.transaction(() => {
      const swarm = this.context.db
        .select()
        .from(schema.swarmVersions)
        .where(
          and(
            eq(schema.swarmVersions.definitionId, value.swarm.definitionId),
            eq(schema.swarmVersions.versionId, value.swarm.versionId),
          ),
        )
        .get();
      if (!swarm) throw new NotFoundError('Published swarm version not found');
      const agents: unknown[] = [];
      const seen = new Set<string>();
      for (const pin of value.agentVersions) {
        const key = JSON.stringify(pin.definition);
        if (seen.has(key)) continue;
        const agent = this.context.db
          .select()
          .from(schema.agentVersions)
          .where(
            and(
              eq(schema.agentVersions.definitionId, pin.definition.definitionId),
              eq(schema.agentVersions.versionId, pin.definition.versionId),
            ),
          )
          .get();
        if (!agent) throw new NotFoundError('Published agent version not found');
        seen.add(key);
        agents.push(agent.value);
      }
      const snapshot = createRunSnapshot(swarm.value, agents);
      const expected = snapshot.swarm.agentNodes
        .map((node) =>
          JSON.stringify([node.id, node.definition.definitionId, node.definition.versionId]),
        )
        .sort();
      const actual = value.agentVersions
        .map((pin) =>
          JSON.stringify([pin.nodeId, pin.definition.definitionId, pin.definition.versionId]),
        )
        .sort();
      if (JSON.stringify(expected) !== JSON.stringify(actual))
        throw new ValidationError('Run agent pins must exactly match its published swarm');
      this.context.db
        .insert(schema.runs)
        .values({
          id: value.id,
          swarmDefinitionId: value.swarm.definitionId,
          swarmVersionId: value.swarm.versionId,
          workspaceId: options.workspaceId ? IdSchema.parse(options.workspaceId) : null,
          parentRunId: options.parentRunId ? IdSchema.parse(options.parentRunId) : null,
          state: value.state,
          createdAt: new Date(value.createdAt).toISOString(),
          updatedAt: new Date(value.updatedAt).toISOString(),
          value,
        })
        .run();
      for (const pin of value.agentVersions)
        this.context.db
          .insert(schema.runAgentVersions)
          .values({
            runId: value.id,
            nodeId: pin.nodeId,
            definitionId: pin.definition.definitionId,
            versionId: pin.definition.versionId,
          })
          .run();
      return value;
    });
  }

  createSession(input: unknown) {
    const value = parseEntity('agent_session', input);
    if (value.providerSession !== null)
      throw new ValidationError(
        'Provider sessions must be bound through ProviderSessionRepository',
      );
    this.context.db
      .insert(schema.sessions)
      .values({
        id: value.id,
        runId: value.runId,
        nodeId: value.nodeId,
        definitionId: value.agentVersion.definitionId,
        versionId: value.agentVersion.versionId,
        state: value.state,
        currentTaskId: value.currentTaskId,
        createdAt: new Date(value.createdAt).toISOString(),
        updatedAt: new Date(value.updatedAt).toISOString(),
        value,
      })
      .run();
    return value;
  }

  createTurn(input: unknown) {
    const value = parseEntity('agent_turn', input);
    this.context.db
      .insert(schema.turns)
      .values({
        id: value.id,
        runId: value.runId,
        sessionId: value.sessionId,
        nodeId: value.nodeId,
        taskId: value.taskId,
        sequence: value.sequence,
        state: value.state,
        createdAt: new Date(value.createdAt).toISOString(),
        updatedAt: new Date(value.updatedAt).toISOString(),
        value,
      })
      .run();
    return value;
  }

  private validateTask(value: EntityByKind['task']): void {
    this.identity(value.requestingIdentity);
    if (value.assignedAgent) this.identity(value.assignedAgent);
    if (value.parentTaskId) {
      const parent = this.get('task', value.parentTaskId);
      if (!parent || parent.runId !== value.runId)
        throw new ValidationError('Parent task must belong to the same run');
    }
    for (const reference of value.artifacts) {
      const artifact = this.get('artifact', reference.artifactId);
      if (
        !artifact ||
        artifact.runId !== value.runId ||
        (artifact.taskId !== null && artifact.taskId !== value.id) ||
        artifact.mimeType !== reference.mimeType ||
        artifact.checksum !== reference.checksum
      )
        throw new ValidationError(
          'Task artifact must match a persisted artifact in the same run and task',
        );
    }
    const findingIds = new Set<string>();
    for (const finding of value.reviewFindings) {
      this.identity(finding.reviewer);
      if (findingIds.has(finding.id)) throw new ValidationError('Duplicate review finding');
      findingIds.add(finding.id);
      if (JSON.stringify(finding.reviewer) !== JSON.stringify(value.requestingIdentity))
        throw new ValidationError('Task reviewer must be the original requester');
      if (
        finding.artifactId &&
        !value.artifacts.some((item) => item.artifactId === finding.artifactId)
      )
        throw new ValidationError('Review finding must reference a task artifact');
    }
    if (value.revisionCount > value.limits.maxRevisions)
      throw new ValidationError('Task revision limit exceeded');
  }

  createTask(input: unknown) {
    const value = parseEntity('task', input);
    this.validateTask(value);
    this.context.db
      .insert(schema.tasks)
      .values({
        id: value.id,
        runId: value.runId,
        parentTaskId: value.parentTaskId,
        assignedSessionId: value.assignedAgent?.sessionId ?? null,
        requesterSessionId:
          value.requestingIdentity.kind === 'agent' ? value.requestingIdentity.sessionId : null,
        state: value.state,
        createdAt: new Date(value.createdAt).toISOString(),
        updatedAt: new Date(value.updatedAt).toISOString(),
        value,
      })
      .run();
    return value;
  }

  createArtifact(input: unknown) {
    const value = parseEntity('artifact', input);
    this.identity(value.producer);
    this.context.db
      .insert(schema.artifacts)
      .values({
        id: value.id,
        runId: value.runId,
        taskId: value.taskId,
        sessionId: value.sessionId,
        producerSessionId: value.producer.kind === 'agent' ? value.producer.sessionId : null,
        createdAt: new Date(value.createdAt).toISOString(),
        value,
      })
      .run();
    return value;
  }

  createApproval(input: unknown) {
    const value = parseEntity('approval', input);
    this.identity(value.requester);
    this.context.db
      .insert(schema.approvals)
      .values({
        id: value.id,
        runId: value.runId,
        taskId: value.taskId,
        requesterSessionId: value.requester.kind === 'agent' ? value.requester.sessionId : null,
        state: value.state,
        createdAt: new Date(value.createdAt).toISOString(),
        value,
      })
      .run();
    return value;
  }

  createToolInvocation(input: unknown) {
    const value = parseEntity('tool_invocation', input);
    const turn = this.get('agent_turn', value.turnId);
    if (!turn || turn.sessionId !== value.sessionId || turn.runId !== value.runId)
      throw new ValidationError('Tool invocation must match its agent turn');
    this.context.db
      .insert(schema.toolInvocations)
      .values({
        id: value.id,
        runId: value.runId,
        sessionId: value.sessionId,
        turnId: value.turnId,
        taskId: value.taskId,
        approvalRequestId: value.approvalRequestId,
        idempotencyKey: value.idempotencyKey,
        state: value.state,
        createdAt: new Date(value.createdAt).toISOString(),
        updatedAt: new Date(value.updatedAt).toISOString(),
        value,
      })
      .run();
    return value;
  }

  createUsage(input: unknown) {
    const value = parseEntity('usage_record', input);
    if (value.turnId) {
      const turn = this.get('agent_turn', value.turnId);
      if (
        !turn ||
        turn.runId !== value.runId ||
        (value.sessionId !== null && turn.sessionId !== value.sessionId)
      )
        throw new ValidationError('Usage must match its referenced turn');
    }
    this.context.db
      .insert(schema.usageRecords)
      .values({
        id: value.id,
        runId: value.runId,
        sessionId: value.sessionId,
        turnId: value.turnId,
        toolInvocationId: value.toolInvocationId,
        recordedAt: new Date(value.recordedAt).toISOString(),
        value,
      })
      .run();
    return value;
  }

  update<K extends MutableKind>(
    kind: K,
    input: unknown,
    expectedRevision: number,
  ): VersionedRecord<EntityByKind[K]> {
    z.number().int().nonnegative().parse(expectedRevision);
    const value = parseEntity(kind, input);
    return this.context.transaction(() => {
      const old = this.getVersioned(kind, value.id);
      if (!old) throw new NotFoundError('Execution record not found');
      if (old.revision !== expectedRevision)
        throw new ConflictError('Stale execution record revision');
      const previous = old.value as unknown as Record<string, unknown>;
      const next = value as unknown as Record<string, unknown>;
      const immutable: Record<MutableKind, string[]> = {
        swarm_run: ['swarm', 'agentVersions', 'inputs', 'limits'],
        agent_session: ['nodeId', 'agentVersion', 'runtimeId', 'adapterVersion', 'providerSession'],
        agent_turn: [
          'sessionId',
          'nodeId',
          'taskId',
          'sequence',
          'inputs',
          'correlationId',
          'causationId',
        ],
        task: [
          'parentTaskId',
          'requestingIdentity',
          'objective',
          'requirements',
          'acceptanceCriteria',
          'limits',
        ],
        approval: [
          'taskId',
          'requester',
          'source',
          'operation',
          'reason',
          'artifacts',
          'expiresAt',
          'onExpiry',
        ],
        tool_invocation: [
          'sessionId',
          'turnId',
          'taskId',
          'toolId',
          'toolVersion',
          'arguments',
          'idempotencyKey',
        ],
      };
      for (const field of ['id', 'runId', 'createdAt', ...immutable[kind]]) {
        if (JSON.stringify(previous[field]) !== JSON.stringify(next[field]))
          throw new ValidationError(`Cannot modify pinned execution field ${field}`);
      }
      if (kind === 'task') {
        const oldTask = parseEntity('task', old.value),
          newTask = parseEntity('task', value);
        this.validateTask(newTask);
        if (
          newTask.state === 'revision_requested' &&
          oldTask.state !== newTask.state &&
          newTask.revisionCount !== oldTask.revisionCount + 1
        )
          throw new ValidationError('Revision requests must increment the revision count');
        for (const finding of oldTask.reviewFindings) {
          if (
            !newTask.reviewFindings.some((item) => JSON.stringify(item) === JSON.stringify(finding))
          )
            throw new ValidationError('Existing review findings cannot be changed or removed');
        }
        if (
          oldTask.assignedAgent !== null &&
          JSON.stringify(oldTask.assignedAgent) !== JSON.stringify(newTask.assignedAgent)
        )
          throw new ValidationError('Assigned task identity cannot change');
        if (
          newTask.revisionCount < oldTask.revisionCount ||
          newTask.revisionCount > oldTask.revisionCount + 1
        )
          throw new ValidationError('Invalid task revision count');
        if (
          newTask.revisionCount !== oldTask.revisionCount &&
          !(oldTask.state === 'awaiting_review' && newTask.state === 'revision_requested')
        )
          throw new ValidationError(
            'Only a review revision request can increment the revision count',
          );
      }
      if (previous.state !== next.state) {
        if (kind === 'swarm_run')
          transitionRunState(
            parseEntity('swarm_run', old.value).state,
            parseEntity('swarm_run', value).state,
          );
        if (kind === 'agent_session')
          transitionAgentSessionState(
            parseEntity('agent_session', old.value).state,
            parseEntity('agent_session', value).state,
          );
        if (kind === 'agent_turn')
          transitionAgentTurnState(
            parseEntity('agent_turn', old.value).state,
            parseEntity('agent_turn', value).state,
          );
        if (kind === 'task')
          transitionTaskState(
            parseEntity('task', old.value).state,
            parseEntity('task', value).state,
          );
      }
      const assignments = ['value = ?', 'state = ?', 'revision = revision + 1'];
      const bindings: (string | number | null)[] = [JSON.stringify(value), String(next.state)];
      if (kind !== 'approval') {
        assignments.push('updated_at = ?');
        bindings.push(String(next.updatedAt));
      }
      if (kind === 'agent_session') {
        assignments.push('current_task_id = ?');
        bindings.push(parseEntity('agent_session', value).currentTaskId);
      }
      if (kind === 'task') {
        const task = parseEntity('task', value);
        this.identity(task.requestingIdentity);
        if (task.assignedAgent) this.identity(task.assignedAgent);
        for (const finding of task.reviewFindings) this.identity(finding.reviewer);
        assignments.push('assigned_session_id = ?', 'requester_session_id = ?');
        bindings.push(
          task.assignedAgent?.sessionId ?? null,
          task.requestingIdentity.kind === 'agent' ? task.requestingIdentity.sessionId : null,
        );
      }
      if (kind === 'tool_invocation') {
        assignments.push('approval_request_id = ?');
        bindings.push(parseEntity('tool_invocation', value).approvalRequestId);
      }
      bindings.push(value.id, expectedRevision);
      const result = this.context.sqlite
        .prepare(
          `UPDATE ${tables[kind]} SET ${assignments.join(', ')} WHERE id = ? AND revision = ?`,
        )
        .run(...bindings);
      if (result.changes !== 1) throw new ConflictError('Execution record changed concurrently');
      return { value, revision: expectedRevision + 1 };
    });
  }

  list<K extends RuntimeEntityKind>(
    kind: K,
    options: PageOptions & { runId?: string } = {},
  ): Page<EntityByKind[K]> {
    const limit = z
      .number()
      .int()
      .min(1)
      .max(200)
      .parse(options.limit ?? 50);
    const clauses: string[] = [];
    const bindings: (string | number)[] = [];
    const timestamp = kind === 'usage_record' ? 'recorded_at' : 'created_at';
    if (options.runId) {
      clauses.push(kind === 'swarm_run' ? 'id = ?' : 'run_id = ?');
      bindings.push(IdSchema.parse(options.runId));
    }
    if (options.cursor) {
      if (options.cursor.length > 1024) throw new ValidationError('Invalid pagination cursor');
      const cursor = CursorSchema.parse(
        JSON.parse(Buffer.from(options.cursor, 'base64url').toString('utf8')),
      );
      clauses.push(`(${timestamp} > ? OR (${timestamp} = ? AND id > ?))`);
      bindings.push(cursor.timestamp, cursor.timestamp, cursor.id);
    }
    bindings.push(limit + 1);
    const rows = this.context.sqlite
      .prepare(
        `SELECT value, id, ${timestamp} AS timestamp FROM ${tables[kind]} ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''} ORDER BY ${timestamp}, id LIMIT ?`,
      )
      .all(...bindings) as { value: string; id: string; timestamp: string }[];
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => parseEntity(kind, JSON.parse(row.value))),
      nextCursor:
        rows.length > limit && last
          ? Buffer.from(JSON.stringify({ timestamp: last.timestamp, id: last.id })).toString(
              'base64url',
            )
          : null,
    };
  }

  newId(): string {
    return randomUUID();
  }
}
