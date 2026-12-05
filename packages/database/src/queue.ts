import {
  checkJsonBounds,
  IdSchema,
  JsonObjectSchema,
  parseEntity,
  UtcTimestampSchema,
  type ExecutionEvent,
  type JsonObject,
  type MessageEnvelope,
} from '@swarm-studio/domain';
import { and, asc, eq, gt, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { DatabaseContext } from './connection.js';
import { ConflictError, NotFoundError } from './errors.js';
import { jobs, messages, events as executionEvents, sessions, turns } from './schema.js';

const JobInputSchema = z.strictObject({
  id: IdSchema,
  runId: IdSchema,
  sessionId: IdSchema.nullable().default(null),
  turnId: IdSchema.nullable().default(null),
  messageId: IdSchema.nullable().default(null),
  kind: z.string().min(1).max(128),
  payload: JsonObjectSchema,
  idempotencyKey: IdSchema,
  availableAt: UtcTimestampSchema,
  priority: z.number().int().min(-1_000_000).max(1_000_000).default(0),
  maxAttempts: z.number().int().positive().max(1_000).default(3),
});
export type CreateJobInput = z.input<typeof JobInputSchema>;
export type DurableJob = Omit<typeof jobs.$inferSelect, 'value'> & { payload: JsonObject };
function jobFromRow(row: typeof jobs.$inferSelect): DurableJob {
  const { value, ...columns } = row;
  return { ...columns, payload: JsonObjectSchema.parse(value) };
}
export interface JobLease {
  job: DurableJob;
  owner: string;
  generation: number;
}
export interface MessageCursor {
  createdAt: string;
  id: string;
}
export interface JobCursor {
  availableAt: string;
  id: string;
}
export interface MessagePage {
  items: MessageEnvelope[];
  nextCursor: MessageCursor | null;
}
export interface EventPage {
  items: ExecutionEvent[];
  nextCursor: number | null;
}
export interface RejectedMessage {
  id: string;
  runId: string;
  senderSessionId: string;
  recipientNodeId: string | null;
  reason: string;
  occurredAt: string;
  details: JsonObject;
}
export interface InboxRecord {
  message: MessageEnvelope;
  sequence: number;
  taskId: string | null;
  assignedTurnId: string | null;
}
function messageContent(value: unknown): unknown {
  const {
    delivery: _delivery,
    deliveredAt: _deliveredAt,
    processedAt: _processedAt,
    ...content
  } = parseEntity('message', value);
  void _delivery;
  void _deliveredAt;
  void _processedAt;
  return content;
}

function limit(value = 50): number {
  return z.number().int().min(1).max(200).parse(value);
}
/** Compare JSON semantically, independent of object property insertion order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Persistence primitives; authorization and scheduling remain engine responsibilities. */
export class QueueRepository {
  constructor(private readonly context: DatabaseContext) {}

  /** Claims and concurrency accounting share one SQLite write lock across processes. */
  claimNext(options: {
    owner: string;
    now: string;
    leaseMs: number;
    globalConcurrency: number;
    kinds?: string[];
  }): JobLease | null {
    const owner = IdSchema.parse(options.owner);
    const now = this.timestamp(options.now);
    const leaseMs = z.number().int().positive().max(86_400_000).parse(options.leaseMs);
    const concurrency = z.number().int().positive().parse(options.globalConcurrency);
    const kinds = options.kinds?.map((kind) => z.string().min(1).max(128).parse(kind));
    return this.context.transaction(() => {
      const active = this.context.sqlite
        .prepare("SELECT count(*) AS count FROM jobs WHERE state = 'running'")
        .get() as { count: number };
      if (active.count >= concurrency || kinds?.length === 0) return null;
      const candidate = this.context.sqlite
        .prepare(
          `
        SELECT j.id FROM jobs j JOIN runs r ON r.id = j.run_id
        LEFT JOIN scheduler_dispatch d ON d.run_id = j.run_id
        WHERE j.state = 'queued' AND j.available_at <= ? AND j.attempts < j.max_attempts
          AND r.state IN ('queued','running')
          AND (SELECT count(*) FROM jobs a WHERE a.run_id = j.run_id AND a.state = 'running') < json_extract(r.value, '$.limits.maxConcurrency')
          AND (j.session_id IS NULL OR NOT EXISTS (SELECT 1 FROM jobs a WHERE a.session_id = j.session_id AND a.state = 'running'))
          AND (j.turn_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM turns earlier JOIN turns current ON current.id = j.turn_id
            WHERE earlier.session_id = current.session_id AND earlier.sequence < current.sequence
              AND earlier.state IN ('queued','running','waiting_for_approval','interrupted')
          ))
          ${kinds ? `AND j.kind IN (${kinds.map(() => '?').join(',')})` : ''}
        ORDER BY coalesce(d.sequence, 0), j.priority DESC, j.available_at, j.id LIMIT 1
      `,
        )
        .get(now, ...(kinds ?? [])) as { id: string } | undefined;
      if (!candidate) return null;
      const expires = new Date(Date.parse(now) + leaseMs).toISOString();
      this.context.sqlite
        .prepare(
          "UPDATE jobs SET state = 'running', attempts = attempts + 1, lease_owner = ?, lease_expires_at = ?, lease_generation = lease_generation + 1, updated_at = ? WHERE id = ?",
        )
        .run(owner, expires, now, candidate.id);
      this.context.sqlite
        .prepare('UPDATE scheduler_clock SET sequence = sequence + 1 WHERE id = 1')
        .run();
      const job = this.getJob(candidate.id);
      this.context.sqlite
        .prepare(
          'INSERT INTO scheduler_dispatch (run_id,sequence) SELECT ?,sequence FROM scheduler_clock WHERE id = 1 ON CONFLICT(run_id) DO UPDATE SET sequence = excluded.sequence',
        )
        .run(job.runId);
      return { job, owner, generation: job.leaseGeneration };
    });
  }

  private timestamp(now: string): string {
    return new Date(UtcTimestampSchema.parse(now)).toISOString();
  }
  private assertLease(lease: JobLease, now: string): DurableJob {
    const job = this.getJob(lease.job.id);
    if (
      job.state !== 'running' ||
      job.leaseOwner !== lease.owner ||
      job.leaseGeneration !== lease.generation ||
      job.leaseExpiresAt === null ||
      job.leaseExpiresAt <= now
    )
      throw new ConflictError('Lease expired or ownership was revoked');
    return job;
  }
  heartbeat(lease: JobLease, now: string, leaseMs: number): boolean {
    now = this.timestamp(now);
    z.number().int().positive().max(86_400_000).parse(leaseMs);
    return this.context.transaction(() => {
      try {
        this.assertLease(lease, now);
      } catch (error) {
        if (error instanceof ConflictError) return false;
        throw error;
      }
      this.context.sqlite
        .prepare('UPDATE jobs SET lease_expires_at = ?, updated_at = ? WHERE id = ?')
        .run(new Date(Date.parse(now) + leaseMs).toISOString(), now, lease.job.id);
      return true;
    });
  }
  /** Fence synchronous lifecycle/journal effects without completing the leased job. */
  withLease<T>(lease: JobLease, now: string, effect: () => T): T {
    now = this.timestamp(now);
    return this.context.transaction(() => {
      const job = this.assertLease(lease, now);
      const run = this.context.sqlite
        .prepare('SELECT state FROM runs WHERE id = ?')
        .get(job.runId) as { state: string } | undefined;
      if (!run || !['running', 'queued', 'pausing'].includes(run.state))
        throw new ConflictError('Run cannot accept a lifecycle effect');
      return this.context.transaction(effect);
    });
  }

  commitLease<T>(lease: JobLease, now: string, effect: () => T): T {
    now = this.timestamp(now);
    return this.context.transaction(() => {
      const job = this.assertLease(lease, now);
      const run = this.context.sqlite
        .prepare('SELECT state FROM runs WHERE id = ?')
        .get(job.runId) as { state: string };
      if (!['running', 'queued', 'pausing'].includes(run.state))
        throw new ConflictError('Run cannot accept a result');
      // DatabaseContext also rejects Promise results and rolls back all callback writes.
      const result = this.context.transaction(effect);
      if (job.turnId) this.completeInboxTurn(job.turnId, now);
      this.context.sqlite
        .prepare(
          "UPDATE jobs SET state = 'completed', lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ?",
        )
        .run(now, job.id);
      return result;
    });
  }
  retryLease(lease: JobLease, options: { now: string; availableAt: string; reason: string }): void {
    const now = this.timestamp(options.now),
      availableAt = this.timestamp(options.availableAt);
    z.string().min(1).max(4096).parse(options.reason);
    if (availableAt < now) throw new ConflictError('Retry cannot be scheduled in the past');
    this.context.transaction(() => {
      const job = this.assertLease(lease, now);
      if (job.attempts >= job.maxAttempts) throw new ConflictError('Job retry limit exhausted');
      this.context.sqlite
        .prepare(
          "UPDATE jobs SET state = 'queued', available_at = ?, lease_owner = NULL, lease_expires_at = NULL, lease_generation = lease_generation + 1, updated_at = ?, last_error = ? WHERE id = ?",
        )
        .run(availableAt, now, options.reason, job.id);
    });
  }
  failLease(lease: JobLease, now: string, reason: string): void {
    now = this.timestamp(now);
    z.string().min(1).max(4096).parse(reason);
    this.context.transaction(() => {
      const job = this.assertLease(lease, now);
      if (job.turnId) this.releaseInboxTurn(job.turnId);
      this.context.sqlite
        .prepare(
          "UPDATE jobs SET state = 'failed', lease_owner = NULL, lease_expires_at = NULL, lease_generation = lease_generation + 1, updated_at = ?, last_error = ? WHERE id = ?",
        )
        .run(now, reason, lease.job.id);
    });
  }
  /** Only queue state changes here; engine must reconcile run, session and turn state. */
  interruptExpired(now: string): DurableJob[] {
    now = this.timestamp(now);
    return this.context.transaction(() => {
      const expired = this.context.sqlite
        .prepare(
          "SELECT id FROM jobs WHERE state = 'running' AND lease_expires_at <= ? ORDER BY id",
        )
        .all(now) as { id: string }[];
      this.context.sqlite
        .prepare(
          "UPDATE jobs SET state = 'interrupted', lease_owner = NULL, lease_expires_at = NULL, lease_generation = lease_generation + 1, updated_at = ? WHERE state = 'running' AND lease_expires_at <= ?",
        )
        .run(now, now);
      return expired.map(({ id }) => {
        const job = this.getJob(id);
        if (job.turnId) this.releaseInboxTurn(job.turnId);
        return job;
      });
    });
  }
  /** Engine may call only after establishing replay safety; uncertain external work must stay interrupted. */
  requeueInterrupted(jobId: string, options: { now: string; availableAt: string }): void {
    const now = this.timestamp(options.now),
      availableAt = this.timestamp(options.availableAt);
    if (availableAt < now) throw new ConflictError('Retry cannot be scheduled in the past');
    const result = this.context.sqlite
      .prepare(
        "UPDATE jobs SET state = 'queued', available_at = ?, updated_at = ? WHERE id = ? AND state = 'interrupted' AND attempts < max_attempts",
      )
      .run(availableAt, now, IdSchema.parse(jobId));
    if (result.changes !== 1) throw new ConflictError('Interrupted job cannot be requeued');
  }
  /** Trusted reconciliation only: engine must establish and validate the interrupted outcome. */
  reconcileJob(jobId: string, now: string, outcome: 'completed' | 'failed' | 'cancelled'): void {
    const state = z.enum(['completed', 'failed', 'cancelled']).parse(outcome);
    const result = this.context.sqlite
      .prepare(
        "UPDATE jobs SET state = ?, lease_owner = NULL, lease_expires_at = NULL, lease_generation = lease_generation + 1, updated_at = ? WHERE id = ? AND state IN ('interrupted','failed')",
      )
      .run(state, this.timestamp(now), IdSchema.parse(jobId));
    if (result.changes !== 1) throw new ConflictError('Job is not awaiting outcome reconciliation');
  }
  cancelRunJobs(runId: string, now: string): number {
    return this.context.sqlite
      .prepare(
        "UPDATE jobs SET state = 'cancelled', lease_owner = NULL, lease_expires_at = NULL, lease_generation = lease_generation + 1, updated_at = ? WHERE run_id = ? AND state IN ('queued','running','interrupted')",
      )
      .run(this.timestamp(now), IdSchema.parse(runId)).changes;
  }
  listJobs(runId: string): DurableJob[] {
    return this.context.db
      .select()
      .from(jobs)
      .where(eq(jobs.runId, IdSchema.parse(runId)))
      .orderBy(asc(jobs.createdAt), asc(jobs.id))
      .all()
      .map(jobFromRow);
  }
  /** Stable logical key plus semantic content; use inside the same routing transaction. */
  recordDelivery(runId: string, key: string, content: JsonObject, now: string): boolean {
    IdSchema.parse(runId);
    IdSchema.parse(key);
    if (checkJsonBounds(content, 4_194_304).length)
      throw new ConflictError('Delivery exceeds JSON bounds');
    const value = canonical(JsonObjectSchema.parse(content));
    return this.context.transaction(() => {
      const old = this.context.sqlite
        .prepare(
          'SELECT content FROM execution_deliveries WHERE run_id = ? AND idempotency_key = ?',
        )
        .get(runId, key) as { content: string } | undefined;
      if (old) {
        if (old.content !== value) throw new ConflictError('Delivery key has different content');
        return false;
      }
      this.context.sqlite
        .prepare(
          'INSERT INTO execution_deliveries (run_id,idempotency_key,content,created_at) VALUES (?,?,?,?)',
        )
        .run(runId, key, value, this.timestamp(now));
      return true;
    });
  }

  createJob(input: CreateJobInput): DurableJob {
    const issues = checkJsonBounds(input, 4_194_304);
    if (issues.length) throw new Error(issues.map((issue) => issue.message).join('; '));
    const value = JobInputSchema.parse(input);
    value.availableAt = new Date(value.availableAt).toISOString();
    return this.context.transaction(() => {
      const existing = this.context.db
        .select()
        .from(jobs)
        .where(and(eq(jobs.runId, value.runId), eq(jobs.idempotencyKey, value.idempotencyKey)))
        .get();
      if (existing) {
        const semantic = JobInputSchema.parse({
          id: existing.id,
          runId: existing.runId,
          sessionId: existing.sessionId,
          turnId: existing.turnId,
          messageId: existing.messageId,
          kind: existing.kind,
          payload: existing.value,
          idempotencyKey: existing.idempotencyKey,
          availableAt: existing.availableAt,
          priority: existing.priority,
          maxAttempts: existing.maxAttempts,
        });
        if (canonical(semantic) !== canonical(value))
          throw new ConflictError('Idempotency key already refers to different job content');
        return jobFromRow(existing);
      }
      if (this.context.db.select({ id: jobs.id }).from(jobs).where(eq(jobs.id, value.id)).get())
        throw new ConflictError('Job ID already exists');
      if (value.turnId !== null) {
        const turn = this.context.db.select().from(turns).where(eq(turns.id, value.turnId)).get();
        if (
          !turn ||
          turn.runId !== value.runId ||
          (value.sessionId !== null && turn.sessionId !== value.sessionId)
        )
          throw new ConflictError('Job turn does not match its run and session');
      }
      const now = new Date().toISOString();
      const { payload, ...columns } = value;
      const row = {
        ...columns,
        value: payload,
        state: 'queued' as const,
        attempts: 0,
        leaseOwner: null,
        leaseExpiresAt: null,
        createdAt: now,
        updatedAt: now,
      };
      return jobFromRow(this.context.db.insert(jobs).values(row).returning().get());
    });
  }

  getJob(id: string): DurableJob {
    const job = this.context.db
      .select()
      .from(jobs)
      .where(eq(jobs.id, IdSchema.parse(id)))
      .get();
    if (!job) throw new NotFoundError('Job not found');
    return jobFromRow(job);
  }

  /** Candidate lookup only; claiming/leases are implemented by SWARM-009. */
  listPendingJobs(options: {
    availableAt: string;
    limit?: number;
    after?: JobCursor;
  }): DurableJob[] {
    const availableAt = new Date(UtcTimestampSchema.parse(options.availableAt)).toISOString();
    const cursor = options.after;
    if (cursor) {
      UtcTimestampSchema.parse(cursor.availableAt);
      IdSchema.parse(cursor.id);
    }
    return this.context.db
      .select()
      .from(jobs)
      .where(
        and(
          eq(jobs.state, 'queued'),
          lte(jobs.availableAt, availableAt),
          cursor
            ? or(
                gt(jobs.availableAt, cursor.availableAt),
                and(eq(jobs.availableAt, cursor.availableAt), gt(jobs.id, cursor.id)),
              )
            : undefined,
        ),
      )
      .orderBy(asc(jobs.availableAt), asc(jobs.id))
      .limit(limit(options.limit))
      .all()
      .map(jobFromRow);
  }

  routeMessageWithJob(
    message: MessageEnvelope,
    activationJob?: CreateJobInput,
    options: { taskId?: string | null } = {},
  ): {
    message: MessageEnvelope;
    job: DurableJob | null;
  } {
    const value = parseEntity('message', message);
    value.createdAt = new Date(value.createdAt).toISOString();
    return this.context.transaction(() => {
      for (const identity of [value.sender, value.recipient]) {
        if (identity.kind !== 'agent') continue;
        const session = this.context.db
          .select()
          .from(sessions)
          .where(eq(sessions.id, identity.sessionId))
          .get();
        if (!session || session.runId !== value.runId || session.nodeId !== identity.nodeId)
          throw new ConflictError('Message identity does not match its stored session');
      }
      const existing = this.context.db
        .select()
        .from(messages)
        .where(eq(messages.id, value.id))
        .get();
      if (
        existing &&
        canonical(messageContent(existing.value)) !== canonical(messageContent(value))
      )
        throw new ConflictError('Message ID already refers to different content');
      if (
        !existing &&
        (value.delivery !== 'pending' || value.deliveredAt !== null || value.processedAt !== null)
      )
        throw new ConflictError('New messages must be pending');
      if (!existing)
        this.context.db
          .insert(messages)
          .values({
            id: value.id,
            runId: value.runId,
            senderSessionId: value.sender.kind === 'agent' ? value.sender.sessionId : null,
            recipientSessionId: value.recipient.sessionId,
            createdAt: value.createdAt,
            state: value.delivery,
            value,
          })
          .run();
      const inbox = this.context.sqlite
        .prepare('SELECT task_id FROM message_inbox WHERE message_id=?')
        .get(value.id) as { task_id: string | null } | undefined;
      const taskId = options.taskId == null ? null : IdSchema.parse(options.taskId);
      if (inbox && inbox.task_id !== taskId)
        throw new ConflictError('Message task association differs');
      if (!inbox) {
        const row = this.context.sqlite
          .prepare(
            'SELECT coalesce(max(sequence),0)+1 AS sequence FROM message_inbox WHERE recipient_session_id=?',
          )
          .get(value.recipient.sessionId) as { sequence: number };
        this.context.sqlite
          .prepare(
            'INSERT INTO message_inbox(message_id,run_id,recipient_session_id,sequence,task_id) VALUES(?,?,?,?,?)',
          )
          .run(value.id, value.runId, value.recipient.sessionId, row.sequence, taskId);
      }
      if (
        activationJob &&
        (activationJob.runId !== value.runId ||
          activationJob.messageId !== value.id ||
          activationJob.sessionId !== value.recipient.sessionId)
      )
        throw new ConflictError('Activation job must reference the routed message and recipient');
      const job = activationJob ? this.createJob(activationJob) : null;
      return { message: existing ? parseEntity('message', existing.value) : value, job };
    });
  }

  listInbox(
    runId: string,
    sessionId: string,
    options: {
      limit?: number;
      afterSequence?: number;
      includeProcessed?: boolean;
      correlationId?: string;
      taskId?: string | null;
    } = {},
  ): { items: InboxRecord[]; nextCursor: number | null } {
    IdSchema.parse(runId);
    IdSchema.parse(sessionId);
    const after = z
        .number()
        .int()
        .nonnegative()
        .parse(options.afterSequence ?? 0),
      pageSize = limit(options.limit);
    if (options.correlationId) IdSchema.parse(options.correlationId);
    if (options.taskId != null) IdSchema.parse(options.taskId);
    const rows = this.context.sqlite
      .prepare(
        `SELECT m.value,i.sequence,i.task_id,i.assigned_turn_id FROM message_inbox i JOIN messages m ON m.id=i.message_id WHERE i.run_id=? AND i.recipient_session_id=? AND i.sequence>? ${options.correlationId ? "AND json_extract(m.value,'$.correlationId')=?" : ''} ${options.taskId !== undefined ? 'AND (i.task_id IS NULL OR i.task_id=?)' : ''} ${options.includeProcessed ? '' : "AND m.state IN ('pending','delivered')"} ORDER BY i.sequence LIMIT ?`,
      )
      .all(
        runId,
        sessionId,
        after,
        ...(options.correlationId ? [options.correlationId] : []),
        ...(options.taskId !== undefined ? [options.taskId] : []),
        pageSize + 1,
      ) as {
      value: string;
      sequence: number;
      task_id: string | null;
      assigned_turn_id: string | null;
    }[];
    const items = rows.slice(0, pageSize).map((row) => ({
      message: parseEntity('message', JSON.parse(row.value)),
      sequence: row.sequence,
      taskId: row.task_id,
      assignedTurnId: row.assigned_turn_id,
    }));
    return { items, nextCursor: rows.length > pageSize ? items.at(-1)!.sequence : null };
  }
  assignInboxToTurn(
    turnId: string,
    options: { limit?: number; messageIds?: string[]; now: string },
  ): InboxRecord[] {
    return this.context.transaction(() => {
      const turn = this.context.sqlite
        .prepare('SELECT value FROM turns WHERE id=?')
        .get(IdSchema.parse(turnId)) as { value: string } | undefined;
      if (!turn) throw new NotFoundError('Turn not found');
      const value = parseEntity('agent_turn', JSON.parse(turn.value));
      const messageIds = options.messageIds
        ? z.array(IdSchema).max(200).parse(options.messageIds)
        : null;
      if (!['queued', 'running'].includes(value.state))
        throw new ConflictError('Only eligible turns may receive inbox messages');
      const rows = this.context.sqlite
        .prepare(
          `SELECT m.value,i.sequence,i.task_id,i.assigned_turn_id FROM message_inbox i JOIN messages m ON m.id=i.message_id WHERE i.run_id=? AND i.recipient_session_id=? AND m.state IN ('pending','delivered') AND (i.assigned_turn_id IS NULL OR i.assigned_turn_id=?) AND (i.task_id IS NULL OR i.task_id=?) AND json_extract(m.value,'$.correlationId')=? ${messageIds ? 'AND i.message_id IN (' + messageIds.map(() => '?').join(',') + ')' : ''} ORDER BY i.sequence LIMIT ?`,
        )
        .all(
          value.runId,
          value.sessionId,
          turnId,
          value.taskId,
          value.correlationId,
          ...(messageIds ?? []),
          limit(options.limit ?? 100),
        ) as {
        value: string;
        sequence: number;
        task_id: string | null;
        assigned_turn_id: string | null;
      }[];
      const records: InboxRecord[] = rows.map((row) => ({
        message: parseEntity('message', JSON.parse(row.value)),
        sequence: row.sequence,
        taskId: row.task_id,
        assignedTurnId: row.assigned_turn_id,
      }));
      const now = this.timestamp(options.now);
      for (const record of records) {
        this.context.sqlite
          .prepare('UPDATE message_inbox SET assigned_turn_id=? WHERE message_id=?')
          .run(turnId, record.message.id);
        if (record.message.delivery === 'pending') {
          const updated = { ...record.message, delivery: 'delivered' as const, deliveredAt: now };
          this.context.sqlite
            .prepare('UPDATE messages SET state=?,value=? WHERE id=?')
            .run(updated.delivery, JSON.stringify(updated), updated.id);
          record.message = updated;
        }
        record.assignedTurnId = turnId;
      }
      return records;
    });
  }
  /** Trusted operator-confirmed completion only; compose with run/job reconciliation transaction. */
  reconcileInboxTurn(turnId: string, options: { messageIds: string[]; now: string }): void {
    const ids = z.array(IdSchema).max(200).parse(options.messageIds);
    if (new Set(ids).size !== ids.length)
      throw new ConflictError('Duplicate inbox reconciliation message');
    const now = this.timestamp(options.now);
    this.context.transaction(() => {
      const row = this.context.sqlite
        .prepare('SELECT value FROM turns WHERE id=?')
        .get(IdSchema.parse(turnId)) as { value: string } | undefined;
      if (!row) throw new NotFoundError('Turn not found');
      const turn = parseEntity('agent_turn', JSON.parse(row.value));
      if (turn.state !== 'interrupted')
        throw new ConflictError('Only interrupted turns may reconcile inbox completion');
      const records = ids.map((id) => {
        const inbox = this.context.sqlite
          .prepare(
            'SELECT m.value,i.task_id,i.assigned_turn_id FROM message_inbox i JOIN messages m ON m.id=i.message_id WHERE i.message_id=?',
          )
          .get(id) as
          { value: string; task_id: string | null; assigned_turn_id: string | null } | undefined;
        if (!inbox) throw new NotFoundError('Inbox message not found');
        const message = parseEntity('message', JSON.parse(inbox.value));
        if (
          message.runId !== turn.runId ||
          message.recipient.sessionId !== turn.sessionId ||
          message.correlationId !== turn.correlationId ||
          (inbox.task_id !== null && inbox.task_id !== turn.taskId) ||
          (inbox.assigned_turn_id !== null && inbox.assigned_turn_id !== turnId) ||
          message.delivery === 'rejected' ||
          (message.delivery === 'processed' && inbox.assigned_turn_id !== turnId)
        )
          throw new ConflictError('Inbox reconciliation message does not belong to this turn');
        return message;
      });
      for (const message of records) {
        if (message.delivery === 'processed') continue;
        this.context.sqlite
          .prepare('UPDATE message_inbox SET assigned_turn_id=? WHERE message_id=?')
          .run(turnId, message.id);
        const updated = {
          ...message,
          delivery: 'processed' as const,
          deliveredAt: message.deliveredAt ?? now,
          processedAt: now,
        };
        this.context.sqlite
          .prepare('UPDATE messages SET state=?,value=? WHERE id=?')
          .run(updated.delivery, JSON.stringify(updated), message.id);
      }
    });
  }

  private completeInboxTurn(turnId: string, now: string): void {
    now = this.timestamp(now);
    const rows = this.context.sqlite
      .prepare(
        "SELECT m.value FROM message_inbox i JOIN messages m ON m.id=i.message_id WHERE i.assigned_turn_id=? AND m.state='delivered'",
      )
      .all(IdSchema.parse(turnId)) as { value: string }[];
    for (const row of rows) {
      const message = parseEntity('message', JSON.parse(row.value));
      const updated = { ...message, delivery: 'processed', processedAt: now };
      this.context.sqlite
        .prepare('UPDATE messages SET state=?,value=? WHERE id=?')
        .run('processed', JSON.stringify(updated), message.id);
    }
  }
  releaseInboxTurn(turnId: string): void {
    this.context.sqlite
      .prepare(
        "UPDATE message_inbox SET assigned_turn_id=NULL WHERE assigned_turn_id=? AND message_id IN (SELECT id FROM messages WHERE state IN ('pending','delivered'))",
      )
      .run(IdSchema.parse(turnId));
  }
  recordRejected(input: {
    id: string;
    runId: string;
    senderSessionId: string;
    recipientNodeId: string | null;
    reason: string;
    occurredAt: string;
    details: JsonObject;
  }): void {
    IdSchema.parse(input.id);
    IdSchema.parse(input.runId);
    IdSchema.parse(input.senderSessionId);
    if (input.recipientNodeId !== null) IdSchema.parse(input.recipientNodeId);
    z.string().min(1).max(256).parse(input.reason);
    if (checkJsonBounds(input.details, 16_384).length)
      throw new ConflictError('Rejection audit metadata exceeds bounds');
    const value = JsonObjectSchema.parse(input.details);
    this.context.sqlite
      .prepare(
        'INSERT INTO rejected_messages(id,run_id,sender_session_id,recipient_node_id,reason,occurred_at,value) VALUES(?,?,?,?,?,?,?)',
      )
      .run(
        input.id,
        input.runId,
        input.senderSessionId,
        input.recipientNodeId,
        input.reason,
        this.timestamp(input.occurredAt),
        JSON.stringify(value),
      );
  }

  listRejected(
    runId: string,
    options: { limit?: number; cursor?: string } = {},
  ): { items: RejectedMessage[]; nextCursor: string | null } {
    IdSchema.parse(runId);
    const pageSize = limit(options.limit);
    const cursor = options.cursor
      ? z
          .strictObject({ createdAt: UtcTimestampSchema, id: IdSchema })
          .parse(
            JSON.parse(
              Buffer.from(z.string().max(1024).parse(options.cursor), 'base64url').toString('utf8'),
            ),
          )
      : null;
    if (cursor) {
      UtcTimestampSchema.parse(cursor.createdAt);
      IdSchema.parse(cursor.id);
    }
    const rows = this.context.sqlite
      .prepare(
        `SELECT id,run_id,sender_session_id,recipient_node_id,reason,occurred_at,value
       FROM rejected_messages WHERE run_id=?
       ${cursor ? 'AND (occurred_at>? OR (occurred_at=? AND id>?))' : ''}
       ORDER BY occurred_at,id LIMIT ?`,
      )
      .all(
        runId,
        ...(cursor
          ? [this.timestamp(cursor.createdAt), this.timestamp(cursor.createdAt), cursor.id]
          : []),
        pageSize + 1,
      ) as {
      id: string;
      run_id: string;
      sender_session_id: string;
      recipient_node_id: string | null;
      reason: string;
      occurred_at: string;
      value: string;
    }[];
    const items = rows.slice(0, pageSize).map((row) => ({
      id: row.id,
      runId: row.run_id,
      senderSessionId: row.sender_session_id,
      recipientNodeId: row.recipient_node_id,
      reason: row.reason,
      occurredAt: row.occurred_at,
      details: JsonObjectSchema.parse(JSON.parse(row.value)),
    }));
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > pageSize && last
          ? Buffer.from(JSON.stringify({ createdAt: last.occurredAt, id: last.id })).toString(
              'base64url',
            )
          : null,
    };
  }

  getMessage(id: string): MessageEnvelope {
    const row = this.context.db
      .select()
      .from(messages)
      .where(eq(messages.id, IdSchema.parse(id)))
      .get();
    if (!row) throw new NotFoundError('Message not found');
    return parseEntity('message', row.value);
  }

  listMessages(
    runId: string,
    options: { limit?: number; after?: MessageCursor; sessionId?: string } = {},
  ): MessagePage {
    IdSchema.parse(runId);
    const pageSize = limit(options.limit);
    const cursor = options.after;
    if (cursor) {
      UtcTimestampSchema.parse(cursor.createdAt);
      IdSchema.parse(cursor.id);
    }
    if (options.sessionId) IdSchema.parse(options.sessionId);
    const rows = this.context.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.runId, runId),
          options.sessionId ? eq(messages.recipientSessionId, options.sessionId) : undefined,
          cursor
            ? or(
                gt(messages.createdAt, cursor.createdAt),
                and(eq(messages.createdAt, cursor.createdAt), gt(messages.id, cursor.id)),
              )
            : undefined,
        ),
      )
      .orderBy(asc(messages.createdAt), asc(messages.id))
      .limit(pageSize + 1)
      .all();
    const items = rows.slice(0, pageSize).map((row) => parseEntity('message', row.value));
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > pageSize && last ? { createdAt: last.createdAt, id: last.id } : null,
    };
  }

  appendEvent(input: Omit<ExecutionEvent, 'sequence'>): ExecutionEvent {
    const issues = checkJsonBounds(input, 4_194_304);
    if (issues.length) throw new Error(issues.map((issue) => issue.message).join('; '));
    parseEntity('execution_event', { ...input, sequence: 1 });
    return this.context.transaction(() => {
      const last = this.context.db
        .select({ sequence: sql<number>`coalesce(max(${executionEvents.sequence}), 0)` })
        .from(executionEvents)
        .where(eq(executionEvents.runId, input.runId))
        .get();
      const event = parseEntity('execution_event', {
        ...input,
        sequence: (last?.sequence ?? 0) + 1,
      });
      if (event.actor.kind === 'agent') {
        const actor = this.context.db
          .select()
          .from(sessions)
          .where(eq(sessions.id, event.actor.sessionId))
          .get();
        if (!actor || actor.runId !== event.runId || actor.nodeId !== event.actor.nodeId)
          throw new ConflictError('Event actor does not match its stored session');
      }
      if (event.turnId !== null) {
        const turn = this.context.db.select().from(turns).where(eq(turns.id, event.turnId)).get();
        if (
          !turn ||
          turn.runId !== event.runId ||
          (event.sessionId !== null && turn.sessionId !== event.sessionId)
        )
          throw new ConflictError('Event turn does not match its run and session');
      }
      this.context.db
        .insert(executionEvents)
        .values({
          id: event.id,
          runId: event.runId,
          sequence: event.sequence,
          sessionId: event.sessionId,
          turnId: event.turnId,
          taskId: event.taskId,
          occurredAt: event.occurredAt,
          value: event,
          type: event.type,
          actorSessionId: event.actor.kind === 'agent' ? event.actor.sessionId : null,
        })
        .run();
      return event;
    });
  }

  listEvents(runId: string, options: { afterSequence?: number; limit?: number } = {}): EventPage {
    IdSchema.parse(runId);
    const after = z
      .number()
      .int()
      .nonnegative()
      .parse(options.afterSequence ?? 0);
    const pageSize = limit(options.limit);
    const rows = this.context.db
      .select()
      .from(executionEvents)
      .where(and(eq(executionEvents.runId, runId), gt(executionEvents.sequence, after)))
      .orderBy(asc(executionEvents.sequence))
      .limit(pageSize + 1)
      .all();
    const items = rows.slice(0, pageSize).map((row) => parseEntity('execution_event', row.value));
    return { items, nextCursor: rows.length > pageSize ? (items.at(-1)?.sequence ?? null) : null };
  }
}
