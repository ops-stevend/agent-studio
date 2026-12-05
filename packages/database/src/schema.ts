import { sql } from 'drizzle-orm';
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  uniqueIndex,
  index,
  foreignKey,
  check,
} from 'drizzle-orm/sqlite-core';
import type {
  ForeignKeyBuilder,
  IndexBuilder,
  CheckBuilder,
  PrimaryKeyBuilder,
} from 'drizzle-orm/sqlite-core';

/** JSON values hold the complete validated entity; normalized columns enforce references and queries. */
export const agentDefinitions = sqliteTable(
  'agent_definitions',
  {
    id: text('id').notNull(),
    draft: text('draft', { mode: 'json' }).$type<unknown>(),
    revision: integer('revision').notNull(),
    archivedAt: text('archived_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    check('agent_definitions_check_0', sql`revision >= 0`),
    check('agent_definitions_check_1', sql`draft IS NULL OR json_extract(draft, '$.id') IS id`),
    check(
      'agent_definitions_check_2',
      sql`draft IS NULL OR json_extract(draft, '$.state') IS 'draft'`,
    ),
    check(
      'agent_definitions_check_3',
      sql`draft IS NULL OR json_extract(draft, '$.revision') IS revision`,
    ),
    check('agent_definitions_draft_json', sql`json_valid("draft") OR "draft" IS NULL`),
  ],
);

export const swarmDefinitions = sqliteTable(
  'swarm_definitions',
  {
    id: text('id').notNull(),
    draft: text('draft', { mode: 'json' }).$type<unknown>(),
    revision: integer('revision').notNull(),
    archivedAt: text('archived_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    check('swarm_definitions_check_0', sql`revision >= 0`),
    check('swarm_definitions_check_1', sql`draft IS NULL OR json_extract(draft, '$.id') IS id`),
    check(
      'swarm_definitions_check_2',
      sql`draft IS NULL OR json_extract(draft, '$.state') IS 'draft'`,
    ),
    check(
      'swarm_definitions_check_3',
      sql`draft IS NULL OR json_extract(draft, '$.revision') IS revision`,
    ),
    check('swarm_definitions_draft_json', sql`json_valid("draft") OR "draft" IS NULL`),
  ],
);

export const agentVersions = sqliteTable(
  'agent_versions',
  {
    definitionId: text('definition_id').notNull(),
    versionId: text('version_id').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.definitionId, t.versionId] }),
    foreignKey({ columns: [t.definitionId], foreignColumns: [agentDefinitions.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('agent_versions_check_0', sql`json_extract(value, '$.id') IS definition_id`),
    check('agent_versions_check_1', sql`json_extract(value, '$.versionId') IS version_id`),
    check('agent_versions_check_2', sql`json_extract(value, '$.state') IS 'published'`),
    check('agent_versions_value_json', sql`json_valid("value")`),
  ],
);

export const swarmVersions = sqliteTable(
  'swarm_versions',
  {
    definitionId: text('definition_id').notNull(),
    versionId: text('version_id').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.definitionId, t.versionId] }),
    foreignKey({ columns: [t.definitionId], foreignColumns: [swarmDefinitions.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('swarm_versions_check_0', sql`json_extract(value, '$.id') IS definition_id`),
    check('swarm_versions_check_1', sql`json_extract(value, '$.versionId') IS version_id`),
    check('swarm_versions_check_2', sql`json_extract(value, '$.state') IS 'published'`),
    check('swarm_versions_value_json', sql`json_valid("value")`),
  ],
);

export const swarmNodes = sqliteTable(
  'swarm_nodes',
  {
    swarmDefinitionId: text('swarm_definition_id').notNull(),
    swarmVersionId: text('swarm_version_id').notNull(),
    nodeId: text('node_id').notNull(),
    kind: text('kind').notNull(),
    agentDefinitionId: text('agent_definition_id'),
    agentVersionId: text('agent_version_id'),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.swarmDefinitionId, t.swarmVersionId, t.nodeId] }),
    foreignKey({
      columns: [t.swarmDefinitionId, t.swarmVersionId],
      foreignColumns: [swarmVersions.definitionId, swarmVersions.versionId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.agentDefinitionId, t.agentVersionId],
      foreignColumns: [agentVersions.definitionId, agentVersions.versionId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check(
      'swarm_nodes_check_0',
      sql`(kind = 'agent' AND agent_definition_id IS NOT NULL AND agent_version_id IS NOT NULL) OR (kind <> 'agent' AND agent_definition_id IS NULL AND agent_version_id IS NULL)`,
    ),
    check('swarm_nodes_value_json', sql`json_valid("value")`),
  ],
);

export const dataConnections = sqliteTable(
  'data_connections',
  {
    swarmDefinitionId: text('swarm_definition_id').notNull(),
    swarmVersionId: text('swarm_version_id').notNull(),
    id: text('id').notNull(),
    sourceNodeId: text('source_node_id').notNull(),
    targetNodeId: text('target_node_id').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.swarmDefinitionId, t.swarmVersionId, t.id] }),
    foreignKey({
      columns: [t.swarmDefinitionId, t.swarmVersionId],
      foreignColumns: [swarmVersions.definitionId, swarmVersions.versionId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.swarmDefinitionId, t.swarmVersionId, t.sourceNodeId],
      foreignColumns: [swarmNodes.swarmDefinitionId, swarmNodes.swarmVersionId, swarmNodes.nodeId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.swarmDefinitionId, t.swarmVersionId, t.targetNodeId],
      foreignColumns: [swarmNodes.swarmDefinitionId, swarmNodes.swarmVersionId, swarmNodes.nodeId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('data_connections_value_json', sql`json_valid("value")`),
  ],
);

export const communicationChannels = sqliteTable(
  'communication_channels',
  {
    swarmDefinitionId: text('swarm_definition_id').notNull(),
    swarmVersionId: text('swarm_version_id').notNull(),
    id: text('id').notNull(),
    senderNodeId: text('sender_node_id').notNull(),
    recipientNodeId: text('recipient_node_id').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.swarmDefinitionId, t.swarmVersionId, t.id] }),
    foreignKey({
      columns: [t.swarmDefinitionId, t.swarmVersionId],
      foreignColumns: [swarmVersions.definitionId, swarmVersions.versionId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.swarmDefinitionId, t.swarmVersionId, t.senderNodeId],
      foreignColumns: [swarmNodes.swarmDefinitionId, swarmNodes.swarmVersionId, swarmNodes.nodeId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.swarmDefinitionId, t.swarmVersionId, t.recipientNodeId],
      foreignColumns: [swarmNodes.swarmDefinitionId, swarmNodes.swarmVersionId, swarmNodes.nodeId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('communication_channels_value_json', sql`json_valid("value")`),
  ],
);

export const workspaces = sqliteTable(
  'workspaces',
  {
    id: text('id').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    check('workspaces_value_json', sql`json_valid("value")`),
  ],
);

export const credentialReferences = sqliteTable(
  'credential_references',
  {
    id: text('id').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    check('credential_references_value_json', sql`json_valid("value")`),
  ],
);

export const settings = sqliteTable(
  'settings',
  {
    key: text('key').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.key] }),
    check('settings_value_json', sql`json_valid("value")`),
  ],
);

export const runs = sqliteTable(
  'runs',
  {
    id: text('id').notNull(),
    swarmDefinitionId: text('swarm_definition_id').notNull(),
    swarmVersionId: text('swarm_version_id').notNull(),
    workspaceId: text('workspace_id'),
    parentRunId: text('parent_run_id'),
    state: text('state').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    revision: integer('revision').notNull().default(0),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('runs_id_swarm_definition_id_swarm_version_id_unique').on(
      t.id,
      t.swarmDefinitionId,
      t.swarmVersionId,
    ),
    foreignKey({
      columns: [t.swarmDefinitionId, t.swarmVersionId],
      foreignColumns: [swarmVersions.definitionId, swarmVersions.versionId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.workspaceId], foreignColumns: [workspaces.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.parentRunId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('runs_check_0', sql`revision >= 0`),
    check('runs_check_1', sql`json_extract(value, '$.swarm.definitionId') IS swarm_definition_id`),
    check('runs_check_2', sql`json_extract(value, '$.swarm.versionId') IS swarm_version_id`),
    check('runs_check_3', sql`json_extract(value, '$.id') IS id`),
    check('runs_value_json', sql`json_valid("value")`),
    index('runs_created_at_id_idx').on(t.createdAt, t.id),
    index('runs_state_created_at_id_idx').on(t.state, t.createdAt, t.id),
  ],
);

export const runAgentVersions = sqliteTable(
  'run_agent_versions',
  {
    runId: text('run_id').notNull(),
    nodeId: text('node_id').notNull(),
    definitionId: text('definition_id').notNull(),
    versionId: text('version_id').notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.runId, t.nodeId] }),
    uniqueIndex('run_agent_versions_run_id_node_id_definition_id_version_id_unique').on(
      t.runId,
      t.nodeId,
      t.definitionId,
      t.versionId,
    ),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.definitionId, t.versionId],
      foreignColumns: [agentVersions.definitionId, agentVersions.versionId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
  ],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').notNull(),
    runId: text('run_id').notNull(),
    nodeId: text('node_id').notNull(),
    definitionId: text('definition_id').notNull(),
    versionId: text('version_id').notNull(),
    currentTaskId: text('current_task_id'),
    updatedAt: text('updated_at').notNull(),
    state: text('state').notNull(),
    createdAt: text('created_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    revision: integer('revision').notNull().default(0),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('sessions_id_run_id_unique').on(t.id, t.runId),
    uniqueIndex('sessions_id_run_id_node_id_unique').on(t.id, t.runId, t.nodeId),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.runId, t.nodeId, t.definitionId, t.versionId],
      foreignColumns: [
        runAgentVersions.runId,
        runAgentVersions.nodeId,
        runAgentVersions.definitionId,
        runAgentVersions.versionId,
      ],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.currentTaskId, t.runId], foreignColumns: [tasks.id, tasks.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('sessions_check_0', sql`revision >= 0`),
    check('sessions_check_1', sql`json_extract(value, '$.id') IS id`),
    check('sessions_check_2', sql`json_extract(value, '$.runId') IS run_id`),
    check('sessions_value_json', sql`json_valid("value")`),
    index('sessions_run_id_created_at_id_idx').on(t.runId, t.createdAt, t.id),
  ],
);

export const tasks = sqliteTable(
  'tasks',
  {
    id: text('id').notNull(),
    runId: text('run_id').notNull(),
    parentTaskId: text('parent_task_id'),
    assignedSessionId: text('assigned_session_id'),
    requesterSessionId: text('requester_session_id'),
    updatedAt: text('updated_at').notNull(),
    state: text('state').notNull(),
    createdAt: text('created_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    revision: integer('revision').notNull().default(0),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('tasks_id_run_id_unique').on(t.id, t.runId),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.parentTaskId, t.runId], foreignColumns: [tasks.id, tasks.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.assignedSessionId, t.runId],
      foreignColumns: [sessions.id, sessions.runId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.requesterSessionId, t.runId],
      foreignColumns: [sessions.id, sessions.runId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('tasks_check_0', sql`revision >= 0`),
    check('tasks_check_1', sql`json_extract(value, '$.id') IS id`),
    check('tasks_check_2', sql`json_extract(value, '$.runId') IS run_id`),
    check('tasks_value_json', sql`json_valid("value")`),
    index('tasks_run_id_created_at_id_idx').on(t.runId, t.createdAt, t.id),
  ],
);

export const turns = sqliteTable(
  'turns',
  {
    id: text('id').notNull(),
    runId: text('run_id').notNull(),
    sessionId: text('session_id').notNull(),
    nodeId: text('node_id').notNull(),
    taskId: text('task_id'),
    sequence: integer('sequence').notNull(),
    state: text('state').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    revision: integer('revision').notNull().default(0),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('turns_id_run_id_unique').on(t.id, t.runId),
    uniqueIndex('turns_session_id_sequence_unique').on(t.sessionId, t.sequence),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.sessionId, t.runId, t.nodeId],
      foreignColumns: [sessions.id, sessions.runId, sessions.nodeId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.taskId, t.runId], foreignColumns: [tasks.id, tasks.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('turns_check_0', sql`sequence > 0`),
    check('turns_check_1', sql`revision >= 0`),
    check('turns_check_2', sql`json_extract(value, '$.id') IS id`),
    check('turns_check_3', sql`json_extract(value, '$.runId') IS run_id`),
    check('turns_value_json', sql`json_valid("value")`),
    index('turns_run_id_created_at_id_idx').on(t.runId, t.createdAt, t.id),
  ],
);

export const messages = sqliteTable(
  'messages',
  {
    id: text('id').notNull(),
    runId: text('run_id').notNull(),
    senderSessionId: text('sender_session_id'),
    recipientSessionId: text('recipient_session_id').notNull(),
    state: text('state').notNull(),
    createdAt: text('created_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('messages_id_run_id_unique').on(t.id, t.runId),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.senderSessionId, t.runId],
      foreignColumns: [sessions.id, sessions.runId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.recipientSessionId, t.runId],
      foreignColumns: [sessions.id, sessions.runId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('messages_check_0', sql`json_extract(value, '$.id') IS id`),
    check('messages_check_1', sql`json_extract(value, '$.runId') IS run_id`),
    check('messages_value_json', sql`json_valid("value")`),
    index('messages_run_id_created_at_id_idx').on(t.runId, t.createdAt, t.id),
    index('messages_run_id_recipient_session_id_created_at_id_idx').on(
      t.runId,
      t.recipientSessionId,
      t.createdAt,
      t.id,
    ),
  ],
);

export const jobs = sqliteTable(
  'jobs',
  {
    id: text('id').notNull(),
    runId: text('run_id').notNull(),
    sessionId: text('session_id'),
    turnId: text('turn_id'),
    messageId: text('message_id'),
    kind: text('kind').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    availableAt: text('available_at').notNull(),
    priority: integer('priority').notNull(),
    maxAttempts: integer('max_attempts').notNull(),
    attempts: integer('attempts').notNull(),
    leaseOwner: text('lease_owner'),
    leaseGeneration: integer('lease_generation').notNull().default(0),
    lastError: text('last_error'),
    leaseExpiresAt: text('lease_expires_at'),
    updatedAt: text('updated_at').notNull(),
    state: text('state').notNull(),
    createdAt: text('created_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('jobs_id_run_id_unique').on(t.id, t.runId),
    uniqueIndex('jobs_run_id_idempotency_key_unique').on(t.runId, t.idempotencyKey),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.sessionId, t.runId], foreignColumns: [sessions.id, sessions.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.turnId, t.runId], foreignColumns: [turns.id, turns.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.messageId, t.runId], foreignColumns: [messages.id, messages.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('jobs_check_0', sql`attempts >= 0`),
    check('jobs_check_1', sql`max_attempts > 0`),
    check('jobs_value_json', sql`json_valid("value")`),
    index('jobs_run_id_created_at_id_idx').on(t.runId, t.createdAt, t.id),
    index('jobs_state_available_at_id_idx').on(t.state, t.availableAt, t.id),
    index('jobs_state_lease_expires_at_id_idx').on(t.state, t.leaseExpiresAt, t.id),
  ],
);

export const artifacts = sqliteTable(
  'artifacts',
  {
    id: text('id').notNull(),
    runId: text('run_id').notNull(),
    taskId: text('task_id'),
    sessionId: text('session_id'),
    producerSessionId: text('producer_session_id'),
    createdAt: text('created_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('artifacts_id_run_id_unique').on(t.id, t.runId),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.taskId, t.runId], foreignColumns: [tasks.id, tasks.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.sessionId, t.runId], foreignColumns: [sessions.id, sessions.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.producerSessionId, t.runId],
      foreignColumns: [sessions.id, sessions.runId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('artifacts_check_0', sql`json_extract(value, '$.id') IS id`),
    check('artifacts_check_1', sql`json_extract(value, '$.runId') IS run_id`),
    check('artifacts_value_json', sql`json_valid("value")`),
    index('artifacts_run_id_created_at_id_idx').on(t.runId, t.createdAt, t.id),
  ],
);

export const approvals = sqliteTable(
  'approvals',
  {
    id: text('id').notNull(),
    runId: text('run_id').notNull(),
    taskId: text('task_id'),
    requesterSessionId: text('requester_session_id'),
    state: text('state').notNull(),
    createdAt: text('created_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    revision: integer('revision').notNull().default(0),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('approvals_id_run_id_unique').on(t.id, t.runId),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.taskId, t.runId], foreignColumns: [tasks.id, tasks.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.requesterSessionId, t.runId],
      foreignColumns: [sessions.id, sessions.runId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('approvals_check_0', sql`revision >= 0`),
    check('approvals_check_1', sql`json_extract(value, '$.id') IS id`),
    check('approvals_check_2', sql`json_extract(value, '$.runId') IS run_id`),
    check('approvals_value_json', sql`json_valid("value")`),
    index('approvals_run_id_created_at_id_idx').on(t.runId, t.createdAt, t.id),
    index('approvals_run_id_state_created_at_id_idx').on(t.runId, t.state, t.createdAt, t.id),
  ],
);

export const toolInvocations = sqliteTable(
  'tool_invocations',
  {
    id: text('id').notNull(),
    runId: text('run_id').notNull(),
    sessionId: text('session_id').notNull(),
    turnId: text('turn_id').notNull(),
    taskId: text('task_id'),
    approvalRequestId: text('approval_request_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    updatedAt: text('updated_at').notNull(),
    state: text('state').notNull(),
    createdAt: text('created_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
    revision: integer('revision').notNull().default(0),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('tool_invocations_id_run_id_unique').on(t.id, t.runId),
    uniqueIndex('tool_invocations_run_id_idempotency_key_unique').on(t.runId, t.idempotencyKey),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.sessionId, t.runId], foreignColumns: [sessions.id, sessions.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.turnId, t.runId], foreignColumns: [turns.id, turns.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.taskId, t.runId], foreignColumns: [tasks.id, tasks.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.approvalRequestId, t.runId],
      foreignColumns: [approvals.id, approvals.runId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('tool_invocations_check_0', sql`revision >= 0`),
    check('tool_invocations_check_1', sql`json_extract(value, '$.id') IS id`),
    check('tool_invocations_check_2', sql`json_extract(value, '$.runId') IS run_id`),
    check('tool_invocations_value_json', sql`json_valid("value")`),
    index('tool_invocations_run_id_created_at_id_idx').on(t.runId, t.createdAt, t.id),
  ],
);

export const events = sqliteTable(
  'events',
  {
    id: text('id').notNull(),
    runId: text('run_id').notNull(),
    sequence: integer('sequence').notNull(),
    sessionId: text('session_id'),
    turnId: text('turn_id'),
    taskId: text('task_id'),
    actorSessionId: text('actor_session_id'),
    type: text('type').notNull(),
    occurredAt: text('occurred_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('events_id_run_id_unique').on(t.id, t.runId),
    uniqueIndex('events_run_id_sequence_unique').on(t.runId, t.sequence),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.sessionId, t.runId], foreignColumns: [sessions.id, sessions.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.turnId, t.runId], foreignColumns: [turns.id, turns.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.taskId, t.runId], foreignColumns: [tasks.id, tasks.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.actorSessionId, t.runId],
      foreignColumns: [sessions.id, sessions.runId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('events_check_0', sql`sequence > 0`),
    check('events_check_1', sql`json_extract(value, '$.id') IS id`),
    check('events_check_2', sql`json_extract(value, '$.runId') IS run_id`),
    check('events_value_json', sql`json_valid("value")`),
    index('events_run_id_occurred_at_id_idx').on(t.runId, t.occurredAt, t.id),
  ],
);

export const usageRecords = sqliteTable(
  'usage_records',
  {
    id: text('id').notNull(),
    runId: text('run_id').notNull(),
    sessionId: text('session_id'),
    turnId: text('turn_id'),
    toolInvocationId: text('tool_invocation_id'),
    recordedAt: text('recorded_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  },
  (t): (ForeignKeyBuilder | IndexBuilder | CheckBuilder | PrimaryKeyBuilder)[] => [
    primaryKey({ columns: [t.id] }),
    uniqueIndex('usage_records_id_run_id_unique').on(t.id, t.runId),
    foreignKey({ columns: [t.runId], foreignColumns: [runs.id] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.sessionId, t.runId], foreignColumns: [sessions.id, sessions.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({ columns: [t.turnId, t.runId], foreignColumns: [turns.id, turns.runId] })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      columns: [t.toolInvocationId, t.runId],
      foreignColumns: [toolInvocations.id, toolInvocations.runId],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('usage_records_check_0', sql`json_extract(value, '$.id') IS id`),
    check('usage_records_check_1', sql`json_extract(value, '$.runId') IS run_id`),
    check('usage_records_value_json', sql`json_valid("value")`),
    index('usage_records_run_id_recorded_at_id_idx').on(t.runId, t.recordedAt, t.id),
  ],
);

export const schedulerDispatch = sqliteTable('scheduler_dispatch', {
  runId: text('run_id')
    .primaryKey()
    .references(() => runs.id, { onDelete: 'restrict' }),
  sequence: integer('sequence').notNull(),
});
export const schedulerClock = sqliteTable('scheduler_clock', {
  id: integer('id').primaryKey(),
  sequence: integer('sequence').notNull(),
});
export const executionStates = sqliteTable('execution_states', {
  runId: text('run_id')
    .primaryKey()
    .references(() => runs.id, { onDelete: 'restrict' }),
  snapshot: text('snapshot').notNull(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  revision: integer('revision').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
});
export const executionDeliveries = sqliteTable(
  'execution_deliveries',
  {
    runId: text('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'restrict' }),
    idempotencyKey: text('idempotency_key').notNull(),
    content: text('content').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.idempotencyKey] })],
);

export const messageInbox = sqliteTable(
  'message_inbox',
  {
    messageId: text('message_id')
      .primaryKey()
      .references(() => messages.id, { onDelete: 'restrict' }),
    runId: text('run_id').notNull(),
    recipientSessionId: text('recipient_session_id').notNull(),
    sequence: integer('sequence').notNull(),
    taskId: text('task_id'),
    assignedTurnId: text('assigned_turn_id'),
  },
  (t) => [
    uniqueIndex('message_inbox_recipient_sequence_unique').on(t.recipientSessionId, t.sequence),
    index('message_inbox_run_recipient_sequence').on(t.runId, t.recipientSessionId, t.sequence),
    index('message_inbox_turn').on(t.assignedTurnId),
    foreignKey({
      columns: [t.recipientSessionId, t.runId],
      foreignColumns: [sessions.id, sessions.runId],
    }).onDelete('restrict'),
    foreignKey({ columns: [t.taskId, t.runId], foreignColumns: [tasks.id, tasks.runId] }).onDelete(
      'restrict',
    ),
    foreignKey({
      columns: [t.assignedTurnId, t.runId],
      foreignColumns: [turns.id, turns.runId],
    }).onDelete('restrict'),
    check('message_inbox_sequence_positive', sql`${t.sequence}>0`),
  ],
);
export const rejectedMessages = sqliteTable(
  'rejected_messages',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'restrict' }),
    senderSessionId: text('sender_session_id').notNull(),
    recipientNodeId: text('recipient_node_id'),
    reason: text('reason').notNull(),
    occurredAt: text('occurred_at').notNull(),
    value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  },
  (t) => [
    index('rejected_messages_run_time').on(t.runId, t.occurredAt, t.id),
    foreignKey({
      columns: [t.senderSessionId, t.runId],
      foreignColumns: [sessions.id, sessions.runId],
    }).onDelete('restrict'),
  ],
);

export const providerSessions = sqliteTable(
  'provider_sessions',
  {
    runtimeId: text('runtime_id').notNull(),
    externalId: text('external_id').notNull(),
    runId: text('run_id').notNull(),
    sessionId: text('session_id').notNull(),
    adapterVersion: text('adapter_version'),
    status: text('status').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.runtimeId, t.externalId] }),
    index('provider_sessions_owner').on(t.sessionId, t.createdAt),
    foreignKey({
      columns: [t.sessionId, t.runId],
      foreignColumns: [sessions.id, sessions.runId],
    }).onDelete('restrict'),
    check('provider_sessions_external_id_bound', sql`length(${t.externalId}) BETWEEN 1 AND 2048`),
    check(
      'provider_sessions_status',
      sql`${t.status} IN ('active','expired','unavailable','closed')`,
    ),
  ],
);
