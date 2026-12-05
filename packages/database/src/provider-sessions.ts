import { IdSchema, UtcTimestampSchema, parseEntity } from '@swarm-studio/domain';
import { z } from 'zod';
import type { DatabaseContext } from './connection.js';
import { ConflictError, NotFoundError } from './errors.js';

const StatusSchema = z.enum(['active', 'expired', 'unavailable', 'closed']);
const ExternalIdSchema = z.string().min(1).max(2048);
const VersionSchema = z.string().min(1).max(128);
export interface ProviderSessionBinding {
  runId: string;
  sessionId: string;
  runtimeId: string;
  adapterVersion: string | null;
  externalId: string;
  status: z.infer<typeof StatusSchema>;
  createdAt: string;
  updatedAt: string;
}
const columns = `run_id AS runId,session_id AS sessionId,runtime_id AS runtimeId,
 adapter_version AS adapterVersion,external_id AS externalId,status,created_at AS createdAt,updated_at AS updatedAt`;

/** Trusted persistence primitives. Workers must compose mutations inside QueueRepository.withLease. */
export class ProviderSessionRepository {
  constructor(private readonly context: DatabaseContext) {}

  get(sessionId: string): ProviderSessionBinding | undefined {
    return this.context.sqlite
      .prepare(
        `SELECT ${columns} FROM provider_sessions WHERE session_id=?
      AND external_id=(SELECT json_extract(value,'$.providerSession.externalId') FROM sessions WHERE id=?)`,
      )
      .get(IdSchema.parse(sessionId), sessionId) as ProviderSessionBinding | undefined;
  }

  list(sessionId: string): ProviderSessionBinding[] {
    return this.context.sqlite
      .prepare(
        `SELECT ${columns} FROM provider_sessions WHERE session_id=? ORDER BY created_at,external_id`,
      )
      .all(IdSchema.parse(sessionId)) as ProviderSessionBinding[];
  }

  pinVersion(input: {
    runId: string;
    sessionId: string;
    runtimeId: string;
    adapterVersion: string;
    now: string;
  }) {
    const runId = IdSchema.parse(input.runId),
      sessionId = IdSchema.parse(input.sessionId),
      runtimeId = IdSchema.parse(input.runtimeId);
    const adapterVersion = VersionSchema.parse(input.adapterVersion);
    const now = new Date(UtcTimestampSchema.parse(input.now)).toISOString();
    return this.context.transaction(() => {
      const session = this.session(sessionId);
      if (session.runId !== runId || session.runtimeId !== runtimeId)
        throw new ConflictError('Provider session must match managed session runtime and run');
      if (
        (session.adapterVersion !== null && session.adapterVersion !== adapterVersion) ||
        this.list(sessionId).some((entry) => entry.adapterVersion !== adapterVersion)
      )
        throw new ConflictError('Provider session adapter version is immutable');
      if (session.adapterVersion === adapterVersion) return session;
      const value = parseEntity('agent_session', { ...session, adapterVersion, updatedAt: now });
      this.context.sqlite
        .prepare('UPDATE sessions SET value=?,updated_at=?,revision=revision+1 WHERE id=?')
        .run(JSON.stringify(value), now, sessionId);
      return value;
    });
  }

  bind(input: {
    runId: string;
    sessionId: string;
    runtimeId: string;
    adapterVersion: string;
    externalId: string;
    now: string;
  }): ProviderSessionBinding {
    const runId = IdSchema.parse(input.runId),
      sessionId = IdSchema.parse(input.sessionId),
      runtimeId = IdSchema.parse(input.runtimeId);
    const adapterVersion = VersionSchema.parse(input.adapterVersion),
      externalId = ExternalIdSchema.parse(input.externalId);
    const now = new Date(UtcTimestampSchema.parse(input.now)).toISOString();
    return this.context.transaction(() => {
      const session = this.session(sessionId);
      if (session.runId !== runId || session.runtimeId !== runtimeId)
        throw new ConflictError('Provider session must match managed session runtime and run');
      this.pinVersion(input);
      const history = this.list(sessionId);
      if (
        history.some(
          (entry) => entry.adapterVersion !== adapterVersion || entry.runtimeId !== runtimeId,
        )
      )
        throw new ConflictError('Provider session adapter version is immutable');
      const existing = this.context.sqlite
        .prepare(`SELECT ${columns} FROM provider_sessions WHERE runtime_id=? AND external_id=?`)
        .get(runtimeId, externalId) as ProviderSessionBinding | undefined;
      if (existing) {
        if (
          existing.sessionId !== sessionId ||
          existing.runId !== runId ||
          existing.adapterVersion !== adapterVersion
        )
          throw new ConflictError(
            'Provider session ID already belongs to another managed owner or version',
          );
        if (session.providerSession?.externalId !== externalId)
          throw new ConflictError(
            'Historical provider sessions cannot replace the current mapping',
          );
        return existing;
      }
      if (
        session.providerSession &&
        !['expired', 'closed'].includes(session.providerSession.status)
      )
        throw new ConflictError('Current provider session must be terminal before replacement');
      this.context.sqlite
        .prepare(
          'INSERT INTO provider_sessions(runtime_id,external_id,run_id,session_id,adapter_version,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(runtimeId, externalId, runId, sessionId, adapterVersion, 'active', now, now);
      this.write(sessionId, { externalId, adapterVersion, status: 'active' }, now);
      return this.get(sessionId)!;
    });
  }

  setStatus(input: {
    sessionId: string;
    externalId: string;
    status: ProviderSessionBinding['status'];
    now: string;
  }): ProviderSessionBinding {
    const sessionId = IdSchema.parse(input.sessionId),
      externalId = ExternalIdSchema.parse(input.externalId),
      status = StatusSchema.parse(input.status);
    const now = new Date(UtcTimestampSchema.parse(input.now)).toISOString();
    return this.context.transaction(() => {
      const session = this.session(sessionId);
      const current = this.context.sqlite
        .prepare(
          `SELECT ${columns} FROM provider_sessions WHERE session_id=? AND runtime_id=? AND external_id=?`,
        )
        .get(sessionId, session.runtimeId, externalId) as ProviderSessionBinding | undefined;
      if (!current) throw new NotFoundError('Provider session not found');
      if (['expired', 'closed'].includes(current.status) && current.status !== status)
        throw new ConflictError('Terminal provider session status is immutable');
      this.context.sqlite
        .prepare(
          'UPDATE provider_sessions SET status=?,updated_at=? WHERE runtime_id=? AND external_id=?',
        )
        .run(status, now, current.runtimeId, externalId);
      if (session.providerSession?.externalId === externalId)
        this.write(
          sessionId,
          {
            externalId,
            ...(current.adapterVersion === null ? {} : { adapterVersion: current.adapterVersion }),
            status,
          },
          now,
        );
      return { ...current, status, updatedAt: now };
    });
  }

  private session(sessionId: string) {
    const row = this.context.sqlite
      .prepare('SELECT value FROM sessions WHERE id=?')
      .get(sessionId) as { value: string } | undefined;
    if (!row) throw new NotFoundError('Managed session not found');
    return parseEntity('agent_session', JSON.parse(row.value));
  }

  private write(
    sessionId: string,
    providerSession: {
      externalId: string;
      adapterVersion?: string;
      status: ProviderSessionBinding['status'];
    },
    now: string,
  ): void {
    const value = parseEntity('agent_session', {
      ...this.session(sessionId),
      providerSession,
      updatedAt: now,
    });
    this.context.sqlite
      .prepare('UPDATE sessions SET value=?,updated_at=?,revision=revision+1 WHERE id=?')
      .run(JSON.stringify(value), now, sessionId);
  }
}
