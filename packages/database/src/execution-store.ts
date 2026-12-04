import {
  checkJsonBounds,
  IdSchema,
  JsonObjectSchema,
  UtcTimestampSchema,
  serializeRunSnapshot,
  deserializeRunSnapshot,
  createRunSnapshot,
  type DeepReadonly,
  type PublishedRunSnapshot,
  type JsonObject,
} from '@swarm-studio/domain';
import { z } from 'zod';
import type { DatabaseContext } from './connection.js';
import { ConflictError, ValidationError } from './errors.js';

export interface ExecutionStateRecord {
  runId: string;
  snapshot: DeepReadonly<PublishedRunSnapshot>;
  state: JsonObject;
  revision: number;
  updatedAt: string;
}
interface StateRow {
  run_id: string;
  snapshot: string;
  value: string;
  revision: number;
  updated_at: string;
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
function snapshotIdentity(snapshot: DeepReadonly<PublishedRunSnapshot>): string {
  return canonical({
    swarm: snapshot.swarm,
    agents: [...snapshot.agents].sort((a, b) => {
      const left = JSON.stringify([a.id, a.versionId]);
      const right = JSON.stringify([b.id, b.versionId]);
      return left < right ? -1 : left > right ? 1 : 0;
    }),
  });
}
function state(value: unknown): JsonObject {
  if (checkJsonBounds(value, 4_194_304).length)
    throw new ValidationError('Execution state exceeds JSON bounds');
  return JsonObjectSchema.parse(value);
}
function fromRow(row: StateRow): ExecutionStateRecord {
  return {
    runId: row.run_id,
    snapshot: deserializeRunSnapshot(row.snapshot),
    state: state(JSON.parse(row.value)),
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}
/** Engine-owned checkpoint data; all methods may compose inside an immediate transaction. */
export class ExecutionStore {
  constructor(private readonly context: DatabaseContext) {}
  create(input: {
    runId: string;
    snapshot: DeepReadonly<PublishedRunSnapshot>;
    state: JsonObject;
    now: string;
  }): ExecutionStateRecord {
    const runId = IdSchema.parse(input.runId);
    const snapshot = serializeRunSnapshot(input.snapshot);
    const value = state(input.state);
    const now = new Date(UtcTimestampSchema.parse(input.now)).toISOString();
    return this.context.transaction(() => {
      const run = this.context.sqlite
        .prepare('SELECT swarm_definition_id, swarm_version_id FROM runs WHERE id = ?')
        .get(runId) as { swarm_definition_id: string; swarm_version_id: string } | undefined;
      if (
        !run ||
        run.swarm_definition_id !== input.snapshot.swarm.id ||
        run.swarm_version_id !== input.snapshot.swarm.versionId
      )
        throw new ConflictError('Snapshot must match the stored run pin');
      const storedSwarm = this.context.sqlite
        .prepare('SELECT value FROM swarm_versions WHERE definition_id = ? AND version_id = ?')
        .get(run.swarm_definition_id, run.swarm_version_id) as { value: string };
      const storedAgents = this.context.sqlite
        .prepare(
          'SELECT DISTINCT a.value FROM run_agent_versions p JOIN agent_versions a ON a.definition_id = p.definition_id AND a.version_id = p.version_id WHERE p.run_id = ?',
        )
        .all(runId) as { value: string }[];
      const authoritative = createRunSnapshot(
        JSON.parse(storedSwarm.value),
        storedAgents.map((agent) => JSON.parse(agent.value)),
      );
      if (snapshotIdentity(authoritative) !== snapshotIdentity(deserializeRunSnapshot(snapshot)))
        throw new ConflictError('Snapshot must exactly match published definitions');
      this.context.sqlite
        .prepare('INSERT INTO execution_states (run_id,snapshot,value,updated_at) VALUES (?,?,?,?)')
        .run(runId, snapshot, JSON.stringify(value), now);
      return this.get(runId)!;
    });
  }
  get(runId: string): ExecutionStateRecord | undefined {
    const row = this.context.sqlite
      .prepare('SELECT * FROM execution_states WHERE run_id = ?')
      .get(IdSchema.parse(runId)) as StateRow | undefined;
    return row ? fromRow(row) : undefined;
  }
  update(
    runId: string,
    input: JsonObject,
    expectedRevision: number,
    now: string,
  ): ExecutionStateRecord {
    IdSchema.parse(runId);
    z.number().int().nonnegative().parse(expectedRevision);
    const value = state(input);
    const updatedAt = new Date(UtcTimestampSchema.parse(now)).toISOString();
    return this.context.transaction(() => {
      const result = this.context.sqlite
        .prepare(
          'UPDATE execution_states SET value = ?, revision = revision + 1, updated_at = ? WHERE run_id = ? AND revision = ?',
        )
        .run(JSON.stringify(value), updatedAt, runId, expectedRevision);
      if (result.changes !== 1) throw new ConflictError('Stale execution checkpoint revision');
      return this.get(runId)!;
    });
  }
  list(): ExecutionStateRecord[] {
    return (
      this.context.sqlite
        .prepare('SELECT * FROM execution_states ORDER BY run_id')
        .all() as StateRow[]
    ).map(fromRow);
  }
}
