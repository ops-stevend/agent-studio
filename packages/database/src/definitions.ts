import { randomUUID } from 'node:crypto';
import {
  deepFreeze,
  parseEntity,
  type AgentDefinition,
  type SwarmDefinition,
  type PublishedAgentDefinition,
  type PublishedSwarmDefinition,
  type DeepReadonly,
} from '@swarm-studio/domain';
import type { DatabaseContext } from './connection.js';
import { ConflictError, NotFoundError, ValidationError } from './errors.js';

type Kind = 'agent' | 'swarm';
type Definition = AgentDefinition | SwarmDefinition;
interface Owner {
  id: string;
  draft: string | null;
  revision: number;
  archived_at: string | null;
}
export interface DefinitionListOptions {
  limit?: number | undefined;
  cursor?: string | undefined;
  includeArchived?: boolean | undefined;
  search?: string | undefined;
  tag?: string | undefined;
  state?: 'draft' | 'published' | undefined;
  runtimeId?: string | undefined;
}
export interface DefinitionPage<T> {
  items: T[];
  nextCursor: string | null;
}
function pageLimit(limit = 50): number {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw new ValidationError('Page limit must be an integer from 1 through 100');
  return limit;
}
function assertRevision(revision: number) {
  if (!Number.isSafeInteger(revision) || revision < 0)
    throw new ValidationError('Expected revision must be a nonnegative integer');
}

/** Draft CAS and publication execute within one synchronous SQLite transaction. */
export class DefinitionRepository {
  constructor(private readonly context: DatabaseContext) {}

  createAgent(raw: unknown): AgentDefinition {
    return this.create('agent', raw) as AgentDefinition;
  }
  createSwarm(raw: unknown): SwarmDefinition {
    return this.create('swarm', raw) as SwarmDefinition;
  }
  getAgent(id: string, includeArchived = false): AgentDefinition {
    return this.get('agent', id, includeArchived) as AgentDefinition;
  }
  getSwarm(id: string, includeArchived = false): SwarmDefinition {
    return this.get('swarm', id, includeArchived) as SwarmDefinition;
  }
  getAgentRecord(id: string, includeArchived = false) {
    return this.context.transaction(() => {
      const owner = this.owner('agent', id, includeArchived);
      return {
        value: this.getAgent(id, includeArchived),
        revision: owner.revision,
        archivedAt: owner.archived_at,
      };
    });
  }
  getSwarmRecord(id: string, includeArchived = false) {
    return this.context.transaction(() => {
      const owner = this.owner('swarm', id, includeArchived);
      return {
        value: this.getSwarm(id, includeArchived),
        revision: owner.revision,
        archivedAt: owner.archived_at,
      };
    });
  }
  getAgentVersion(id: string, versionId: string): DeepReadonly<PublishedAgentDefinition> {
    return deepFreeze(
      this.version('agent', id, versionId),
    ) as DeepReadonly<PublishedAgentDefinition>;
  }
  getSwarmVersion(id: string, versionId: string): DeepReadonly<PublishedSwarmDefinition> {
    return deepFreeze(
      this.version('swarm', id, versionId),
    ) as DeepReadonly<PublishedSwarmDefinition>;
  }
  updateAgent(raw: unknown, expectedRevision: number): AgentDefinition {
    return this.update('agent', raw, expectedRevision) as AgentDefinition;
  }
  updateSwarm(raw: unknown, expectedRevision: number): SwarmDefinition {
    return this.update('swarm', raw, expectedRevision) as SwarmDefinition;
  }
  publishAgent(
    id: string,
    expectedRevision: number,
    versionId: string = randomUUID(),
  ): DeepReadonly<PublishedAgentDefinition> {
    return this.publish(
      'agent',
      id,
      expectedRevision,
      versionId,
    ) as DeepReadonly<PublishedAgentDefinition>;
  }
  publishSwarm(
    id: string,
    expectedRevision: number,
    versionId: string = randomUUID(),
  ): DeepReadonly<PublishedSwarmDefinition> {
    return this.publish(
      'swarm',
      id,
      expectedRevision,
      versionId,
    ) as DeepReadonly<PublishedSwarmDefinition>;
  }
  editPublishedAgent(id: string, versionId: string, expectedRevision?: number): AgentDefinition {
    return this.editPublished('agent', id, versionId, expectedRevision) as AgentDefinition;
  }
  editPublishedSwarm(id: string, versionId: string, expectedRevision?: number): SwarmDefinition {
    return this.editPublished('swarm', id, versionId, expectedRevision) as SwarmDefinition;
  }
  archiveAgent(id: string, expectedRevision: number): void {
    this.archive('agent', id, expectedRevision);
  }
  archiveSwarm(id: string, expectedRevision: number): void {
    this.archive('swarm', id, expectedRevision);
  }
  deleteAgentDraft(id: string, expectedRevision: number): void {
    this.deleteDraft('agent', id, expectedRevision);
  }
  deleteSwarmDraft(id: string, expectedRevision: number): void {
    this.deleteDraft('swarm', id, expectedRevision);
  }
  listAgents(options: DefinitionListOptions = {}): DefinitionPage<AgentDefinition> {
    return this.list('agent', options) as DefinitionPage<AgentDefinition>;
  }
  listSwarms(options: DefinitionListOptions = {}): DefinitionPage<SwarmDefinition> {
    return this.list('swarm', options) as DefinitionPage<SwarmDefinition>;
  }
  /** Latest immutable publication per active owner, including owners with a newer draft. */
  listPublishedAgentRecords(
    options: Pick<DefinitionListOptions, 'limit' | 'cursor' | 'search'> = {},
  ) {
    const limit = pageLimit(options.limit);
    return this.context.transaction(() => {
      const rows = this.context.sqlite
        .prepare(
          `
        WITH published AS (
          SELECT d.id, d.revision,
            (SELECT v.version_id FROM agent_versions v WHERE v.definition_id = d.id
             ORDER BY v.created_at DESC, v.rowid DESC LIMIT 1) AS version_id
          FROM agent_definitions d WHERE d.archived_at IS NULL
        )
        SELECT p.id, p.revision, p.version_id FROM published p
        JOIN agent_versions v ON v.definition_id = p.id AND v.version_id = p.version_id
        WHERE p.id > ? AND (? = '' OR instr(lower(json_extract(v.value, '$.name')), lower(?)) > 0
          OR instr(lower(json_extract(v.value, '$.description')), lower(?)) > 0)
        ORDER BY p.id LIMIT ?
      `,
        )
        .all(
          options.cursor ?? '',
          options.search ?? '',
          options.search ?? '',
          options.search ?? '',
          limit + 1,
        ) as { id: string; revision: number; version_id: string }[];
      return {
        items: rows
          .slice(0, limit)
          .map((row) => ({
            value: this.getAgentVersion(row.id, row.version_id),
            revision: row.revision,
            archivedAt: null,
          })),
        nextCursor: rows.length > limit ? rows[limit - 1]!.id : null,
      };
    });
  }
  listAgentVersions(
    id: string,
    options: DefinitionListOptions = {},
  ): DefinitionPage<DeepReadonly<PublishedAgentDefinition>> {
    return this.versions('agent', id, options) as DefinitionPage<
      DeepReadonly<PublishedAgentDefinition>
    >;
  }
  listSwarmVersions(
    id: string,
    options: DefinitionListOptions = {},
  ): DefinitionPage<DeepReadonly<PublishedSwarmDefinition>> {
    return this.versions('swarm', id, options) as DefinitionPage<
      DeepReadonly<PublishedSwarmDefinition>
    >;
  }

  private parse(kind: Kind, raw: unknown): Definition {
    return kind === 'agent'
      ? parseEntity('agent_definition', raw)
      : parseEntity('swarm_definition', raw);
  }
  private owner(kind: Kind, id: string, includeArchived = false): Owner {
    const owner = this.context.sqlite
      .prepare(`SELECT * FROM ${kind}_definitions WHERE id = ?`)
      .get(id) as Owner | undefined;
    if (!owner || (!includeArchived && owner.archived_at !== null))
      throw new NotFoundError(`${kind} definition not found: ${id}`);
    return owner;
  }
  private current(kind: Kind, id: string, expectedRevision: number): Owner {
    assertRevision(expectedRevision);
    const owner = this.owner(kind, id);
    if (owner.revision !== expectedRevision) throw new ConflictError('Definition revision changed');
    return owner;
  }
  private create(kind: Kind, raw: unknown): Definition {
    const value = this.parse(kind, raw);
    if (value.state !== 'draft' || value.revision !== 0)
      throw new ValidationError('New definitions must be revision zero drafts');
    return this.context.transaction(() => {
      if (
        this.context.sqlite.prepare(`SELECT 1 FROM ${kind}_definitions WHERE id = ?`).get(value.id)
      )
        throw new ConflictError('Definition ID already exists');
      this.context.sqlite
        .prepare(
          `INSERT INTO ${kind}_definitions (id, draft, revision, archived_at, created_at, updated_at) VALUES (?, ?, 0, NULL, ?, ?)`,
        )
        .run(value.id, JSON.stringify(value), value.metadata.createdAt, value.metadata.updatedAt);
      return value;
    });
  }
  private get(kind: Kind, id: string, includeArchived: boolean): Definition {
    const owner = this.owner(kind, id, includeArchived);
    if (owner.draft !== null) return this.parse(kind, JSON.parse(owner.draft));
    const row = this.context.sqlite
      .prepare(
        `SELECT value FROM ${kind}_versions WHERE definition_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      )
      .get(id) as { value: string } | undefined;
    if (!row) throw new NotFoundError('Definition has no draft or published version');
    return deepFreeze(this.parse(kind, JSON.parse(row.value))) as Definition;
  }
  private version(kind: Kind, id: string, versionId: string): Definition {
    const row = this.context.sqlite
      .prepare(`SELECT value FROM ${kind}_versions WHERE definition_id = ? AND version_id = ?`)
      .get(id, versionId) as { value: string } | undefined;
    if (!row) throw new NotFoundError('Published definition version not found');
    const value = this.parse(kind, JSON.parse(row.value));
    if (value.state !== 'published') throw new ValidationError('Stored version is not published');
    return value;
  }
  private update(kind: Kind, raw: unknown, expectedRevision: number): Definition {
    const value = this.parse(kind, raw);
    if (value.state !== 'draft' || value.revision !== expectedRevision)
      throw new ConflictError('Draft must carry the expected revision');
    return this.context.transaction(() => {
      const owner = this.current(kind, value.id, expectedRevision);
      if (owner.draft === null)
        throw new ConflictError('Create a draft from a published version before editing');
      const previous = this.parse(kind, JSON.parse(owner.draft));
      const next = this.parse(kind, {
        ...value,
        revision: owner.revision + 1,
        metadata: {
          ...value.metadata,
          createdAt: previous.metadata.createdAt,
          updatedAt: new Date().toISOString(),
        },
      });
      this.writeDraft(kind, owner, next);
      return next;
    });
  }
  private writeDraft(kind: Kind, owner: Owner, value: Definition) {
    const result = this.context.sqlite
      .prepare(
        `UPDATE ${kind}_definitions SET draft = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ? AND archived_at IS NULL`,
      )
      .run(JSON.stringify(value), new Date().toISOString(), owner.id, owner.revision);
    if (result.changes !== 1) throw new ConflictError('Definition revision changed');
  }
  private publish(
    kind: Kind,
    id: string,
    expectedRevision: number,
    versionId: string,
  ): DeepReadonly<Definition> {
    return this.context.transaction(() => {
      const owner = this.current(kind, id, expectedRevision);
      if (owner.draft === null) throw new ConflictError('No draft to publish');
      const draft = this.parse(kind, JSON.parse(owner.draft));
      if (draft.state !== 'draft') throw new ValidationError('Stored draft is not a draft');
      const fields = { ...draft };
      Reflect.deleteProperty(fields, 'revision');
      const now = new Date().toISOString();
      const published = this.parse(kind, {
        ...fields,
        state: 'published',
        versionId,
        publishedAt: now,
        metadata: { ...fields.metadata, updatedAt: now },
      });
      if (
        this.context.sqlite
          .prepare(`SELECT 1 FROM ${kind}_versions WHERE definition_id = ? AND version_id = ?`)
          .get(id, versionId)
      )
        throw new ConflictError('Version ID already exists');
      this.context.sqlite
        .prepare(
          `INSERT INTO ${kind}_versions (definition_id, version_id, value, created_at) VALUES (?, ?, ?, ?)`,
        )
        .run(id, versionId, JSON.stringify(published), now);
      if (kind === 'swarm') this.graph(published as PublishedSwarmDefinition);
      const result = this.context.sqlite
        .prepare(
          `UPDATE ${kind}_definitions SET draft = NULL, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ? AND archived_at IS NULL`,
        )
        .run(now, id, expectedRevision);
      if (result.changes !== 1) throw new ConflictError('Definition revision changed');
      return deepFreeze(published);
    });
  }
  private graph(swarm: PublishedSwarmDefinition) {
    const sqlite = this.context.sqlite;
    const insertNode = sqlite.prepare(
      'INSERT INTO swarm_nodes (swarm_definition_id, swarm_version_id, node_id, kind, agent_definition_id, agent_version_id, value) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    for (const node of [...swarm.agentNodes, ...swarm.controlNodes]) {
      insertNode.run(
        swarm.id,
        swarm.versionId,
        node.id,
        node.kind,
        node.kind === 'agent' ? node.definition.definitionId : null,
        node.kind === 'agent' ? node.definition.versionId : null,
        JSON.stringify(node),
      );
    }
    for (const edge of swarm.dataConnections)
      sqlite
        .prepare(
          'INSERT INTO data_connections (swarm_definition_id, swarm_version_id, id, source_node_id, target_node_id, value) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(
          swarm.id,
          swarm.versionId,
          edge.id,
          edge.source.nodeId,
          edge.target.nodeId,
          JSON.stringify(edge),
        );
    for (const edge of swarm.communicationChannels)
      sqlite
        .prepare(
          'INSERT INTO communication_channels (swarm_definition_id, swarm_version_id, id, sender_node_id, recipient_node_id, value) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(
          swarm.id,
          swarm.versionId,
          edge.id,
          edge.senderId,
          edge.recipientId,
          JSON.stringify(edge),
        );
  }
  private editPublished(
    kind: Kind,
    id: string,
    versionId: string,
    expectedRevision?: number,
  ): Definition {
    return this.context.transaction(() => {
      const owner =
        expectedRevision === undefined
          ? this.owner(kind, id)
          : this.current(kind, id, expectedRevision);
      if (owner.draft !== null) throw new ConflictError('A draft already exists');
      const published = this.version(kind, id, versionId);
      if (published.state !== 'published') throw new ValidationError('Expected published version');
      const fields = { ...published };
      Reflect.deleteProperty(fields, 'publishedAt');
      const draft = this.parse(kind, {
        ...fields,
        state: 'draft',
        versionId: null,
        revision: owner.revision + 1,
        metadata: { ...fields.metadata, updatedAt: new Date().toISOString() },
      });
      this.writeDraft(kind, owner, draft);
      return draft;
    });
  }
  private archive(kind: Kind, id: string, expectedRevision: number): void {
    this.context.transaction(() => {
      this.current(kind, id, expectedRevision);
      const now = new Date().toISOString();
      const result = this.context.sqlite
        .prepare(
          `UPDATE ${kind}_definitions SET archived_at = ?, updated_at = ?, draft = CASE WHEN draft IS NULL THEN NULL ELSE json_set(draft, '$.revision', revision + 1) END, revision = revision + 1 WHERE id = ? AND revision = ? AND archived_at IS NULL`,
        )
        .run(now, now, id, expectedRevision);
      if (result.changes !== 1) throw new ConflictError('Definition revision changed');
    });
  }
  private deleteDraft(kind: Kind, id: string, expectedRevision: number): void {
    this.context.transaction(() => {
      const owner = this.current(kind, id, expectedRevision);
      if (owner.draft === null) throw new ConflictError('No draft to delete');
      const result = this.context.sqlite
        .prepare(
          `UPDATE ${kind}_definitions SET draft = NULL, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ? AND archived_at IS NULL`,
        )
        .run(new Date().toISOString(), id, expectedRevision);
      if (result.changes !== 1) throw new ConflictError('Definition revision changed');
    });
  }
  private list(kind: Kind, options: DefinitionListOptions): DefinitionPage<Definition> {
    const limit = pageLimit(options.limit);
    // Project the same current value as get(): draft first, otherwise latest publication.
    // Filter in SQL before applying the page limit so sparse matches remain pageable.
    const filters: string[] = [];
    const parameters: (string | number)[] = [options.cursor ?? ''];
    if (!options.includeArchived) filters.push('archived_at IS NULL');
    if (options.search) {
      filters.push(
        "(instr(lower(json_extract(value, '$.name')), lower(?)) > 0 OR instr(lower(json_extract(value, '$.description')), lower(?)) > 0)",
      );
      parameters.push(options.search, options.search);
    }
    if (options.tag) {
      filters.push(
        "EXISTS (SELECT 1 FROM json_each(current.value, '$.tags') AS tag WHERE tag.value = ?)",
      );
      parameters.push(options.tag);
    }
    if (options.state) {
      filters.push("json_extract(value, '$.state') = ?");
      parameters.push(options.state);
    }
    if (options.runtimeId) {
      filters.push("json_extract(value, '$.runtime.runtimeId') = ?");
      parameters.push(options.runtimeId);
    }
    parameters.push(limit + 1);
    const rows = this.context.sqlite
      .prepare(
        `WITH current AS (SELECT d.id, d.archived_at, COALESCE(d.draft,
          (SELECT v.value FROM ${kind}_versions v WHERE v.definition_id = d.id ORDER BY v.created_at DESC, v.rowid DESC LIMIT 1)) AS value
          FROM ${kind}_definitions d)
         SELECT id FROM current WHERE id > ? AND value IS NOT NULL ${filters.map((filter) => `AND ${filter}`).join(' ')} ORDER BY id LIMIT ?`,
      )
      .all(...parameters) as { id: string }[];
    const items = rows
      .slice(0, limit)
      .map((row) => this.get(kind, row.id, options.includeArchived ?? false));
    return { items, nextCursor: rows.length > limit ? rows[limit - 1]!.id : null };
  }
  private versions(
    kind: Kind,
    id: string,
    options: DefinitionListOptions,
  ): DefinitionPage<DeepReadonly<Definition>> {
    this.owner(kind, id, true);
    const limit = pageLimit(options.limit);
    const rows = this.context.sqlite
      .prepare(
        `SELECT version_id, value FROM ${kind}_versions WHERE definition_id = ? AND version_id > ? ORDER BY version_id LIMIT ?`,
      )
      .all(id, options.cursor ?? '', limit + 1) as { version_id: string; value: string }[];
    return {
      items: rows.slice(0, limit).map((row) => deepFreeze(this.parse(kind, JSON.parse(row.value)))),
      nextCursor: rows.length > limit ? rows[limit - 1]!.version_id : null,
    };
  }
}
