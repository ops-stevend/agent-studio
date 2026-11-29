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

function limit(value = 50): number {
  return z.number().int().min(1).max(200).parse(value);
}
/** Compare JSON semantically, independent of object property insertion order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Persistence primitives; authorization and scheduling remain engine responsibilities. */
export class QueueRepository {
  constructor(private readonly context: DatabaseContext) {}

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
      if (existing && canonical(existing.value) !== canonical(value))
        throw new ConflictError('Message ID already refers to different content');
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
      if (
        activationJob &&
        (activationJob.runId !== value.runId ||
          activationJob.messageId !== value.id ||
          activationJob.sessionId !== value.recipient.sessionId)
      )
        throw new ConflictError('Activation job must reference the routed message and recipient');
      const job = activationJob ? this.createJob(activationJob) : null;
      return { message: value, job };
    });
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
