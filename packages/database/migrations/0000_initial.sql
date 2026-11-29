CREATE TABLE "agent_definitions" (
  "id" TEXT NOT NULL,
  "draft" TEXT,
  "revision" INTEGER NOT NULL,
  "archived_at" TEXT,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  PRIMARY KEY ("id"),
  CHECK (revision >= 0),
  CHECK (draft IS NULL OR json_extract(draft, '$.id') IS id),
  CHECK (draft IS NULL OR json_extract(draft, '$.state') IS 'draft'),
  CHECK (draft IS NULL OR json_extract(draft, '$.revision') IS revision),
  CHECK (json_valid("draft") OR "draft" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "swarm_definitions" (
  "id" TEXT NOT NULL,
  "draft" TEXT,
  "revision" INTEGER NOT NULL,
  "archived_at" TEXT,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  PRIMARY KEY ("id"),
  CHECK (revision >= 0),
  CHECK (draft IS NULL OR json_extract(draft, '$.id') IS id),
  CHECK (draft IS NULL OR json_extract(draft, '$.state') IS 'draft'),
  CHECK (draft IS NULL OR json_extract(draft, '$.revision') IS revision),
  CHECK (json_valid("draft") OR "draft" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "agent_versions" (
  "definition_id" TEXT NOT NULL,
  "version_id" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY ("definition_id", "version_id"),
  FOREIGN KEY ("definition_id") REFERENCES "agent_definitions" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (json_extract(value, '$.id') IS definition_id),
  CHECK (json_extract(value, '$.versionId') IS version_id),
  CHECK (json_extract(value, '$.state') IS 'published'),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE TABLE "swarm_versions" (
  "definition_id" TEXT NOT NULL,
  "version_id" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  PRIMARY KEY ("definition_id", "version_id"),
  FOREIGN KEY ("definition_id") REFERENCES "swarm_definitions" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (json_extract(value, '$.id') IS definition_id),
  CHECK (json_extract(value, '$.versionId') IS version_id),
  CHECK (json_extract(value, '$.state') IS 'published'),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE TABLE "swarm_nodes" (
  "swarm_definition_id" TEXT NOT NULL,
  "swarm_version_id" TEXT NOT NULL,
  "node_id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "agent_definition_id" TEXT,
  "agent_version_id" TEXT,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("swarm_definition_id", "swarm_version_id", "node_id"),
  FOREIGN KEY ("swarm_definition_id", "swarm_version_id") REFERENCES "swarm_versions" ("definition_id", "version_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("agent_definition_id", "agent_version_id") REFERENCES "agent_versions" ("definition_id", "version_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((kind = 'agent' AND agent_definition_id IS NOT NULL AND agent_version_id IS NOT NULL) OR (kind <> 'agent' AND agent_definition_id IS NULL AND agent_version_id IS NULL)),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE TABLE "data_connections" (
  "swarm_definition_id" TEXT NOT NULL,
  "swarm_version_id" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "source_node_id" TEXT NOT NULL,
  "target_node_id" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("swarm_definition_id", "swarm_version_id", "id"),
  FOREIGN KEY ("swarm_definition_id", "swarm_version_id") REFERENCES "swarm_versions" ("definition_id", "version_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("swarm_definition_id", "swarm_version_id", "source_node_id") REFERENCES "swarm_nodes" ("swarm_definition_id", "swarm_version_id", "node_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("swarm_definition_id", "swarm_version_id", "target_node_id") REFERENCES "swarm_nodes" ("swarm_definition_id", "swarm_version_id", "node_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE TABLE "communication_channels" (
  "swarm_definition_id" TEXT NOT NULL,
  "swarm_version_id" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "sender_node_id" TEXT NOT NULL,
  "recipient_node_id" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("swarm_definition_id", "swarm_version_id", "id"),
  FOREIGN KEY ("swarm_definition_id", "swarm_version_id") REFERENCES "swarm_versions" ("definition_id", "version_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("swarm_definition_id", "swarm_version_id", "sender_node_id") REFERENCES "swarm_nodes" ("swarm_definition_id", "swarm_version_id", "node_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("swarm_definition_id", "swarm_version_id", "recipient_node_id") REFERENCES "swarm_nodes" ("swarm_definition_id", "swarm_version_id", "node_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
  "id" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  PRIMARY KEY ("id"),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE TABLE "credential_references" (
  "id" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  PRIMARY KEY ("id"),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE TABLE "settings" (
  "key" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  PRIMARY KEY ("key"),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE TABLE "runs" (
  "id" TEXT NOT NULL,
  "swarm_definition_id" TEXT NOT NULL,
  "swarm_version_id" TEXT NOT NULL,
  "workspace_id" TEXT,
  "parent_run_id" TEXT,
  "state" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "swarm_definition_id", "swarm_version_id"),
  FOREIGN KEY ("swarm_definition_id", "swarm_version_id") REFERENCES "swarm_versions" ("definition_id", "version_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("parent_run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (revision >= 0),
  CHECK (json_extract(value, '$.swarm.definitionId') IS swarm_definition_id),
  CHECK (json_extract(value, '$.swarm.versionId') IS swarm_version_id),
  CHECK (json_extract(value, '$.id') IS id),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "runs_created_at_id_idx" ON "runs" ("created_at", "id");
--> statement-breakpoint
CREATE INDEX "runs_state_created_at_id_idx" ON "runs" ("state", "created_at", "id");
--> statement-breakpoint
CREATE TABLE "run_agent_versions" (
  "run_id" TEXT NOT NULL,
  "node_id" TEXT NOT NULL,
  "definition_id" TEXT NOT NULL,
  "version_id" TEXT NOT NULL,
  PRIMARY KEY ("run_id", "node_id"),
  UNIQUE ("run_id", "node_id", "definition_id", "version_id"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("definition_id", "version_id") REFERENCES "agent_versions" ("definition_id", "version_id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
--> statement-breakpoint
CREATE TABLE "sessions" (
  "id" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "node_id" TEXT NOT NULL,
  "definition_id" TEXT NOT NULL,
  "version_id" TEXT NOT NULL,
  "current_task_id" TEXT,
  "updated_at" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "run_id"),
  UNIQUE ("id", "run_id", "node_id"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("run_id", "node_id", "definition_id", "version_id") REFERENCES "run_agent_versions" ("run_id", "node_id", "definition_id", "version_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("current_task_id", "run_id") REFERENCES "tasks" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (revision >= 0),
  CHECK (json_extract(value, '$.id') IS id),
  CHECK (json_extract(value, '$.runId') IS run_id),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "sessions_run_id_created_at_id_idx" ON "sessions" ("run_id", "created_at", "id");
--> statement-breakpoint
CREATE TABLE "tasks" (
  "id" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "parent_task_id" TEXT,
  "assigned_session_id" TEXT,
  "requester_session_id" TEXT,
  "updated_at" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "run_id"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("parent_task_id", "run_id") REFERENCES "tasks" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("assigned_session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("requester_session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (revision >= 0),
  CHECK (json_extract(value, '$.id') IS id),
  CHECK (json_extract(value, '$.runId') IS run_id),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "tasks_run_id_created_at_id_idx" ON "tasks" ("run_id", "created_at", "id");
--> statement-breakpoint
CREATE TABLE "turns" (
  "id" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "node_id" TEXT NOT NULL,
  "task_id" TEXT,
  "sequence" INTEGER NOT NULL,
  "state" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "run_id"),
  UNIQUE ("session_id", "sequence"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("session_id", "run_id", "node_id") REFERENCES "sessions" ("id", "run_id", "node_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("task_id", "run_id") REFERENCES "tasks" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (sequence > 0),
  CHECK (revision >= 0),
  CHECK (json_extract(value, '$.id') IS id),
  CHECK (json_extract(value, '$.runId') IS run_id),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "turns_run_id_created_at_id_idx" ON "turns" ("run_id", "created_at", "id");
--> statement-breakpoint
CREATE TABLE "messages" (
  "id" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "sender_session_id" TEXT,
  "recipient_session_id" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "run_id"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("sender_session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("recipient_session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (json_extract(value, '$.id') IS id),
  CHECK (json_extract(value, '$.runId') IS run_id),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "messages_run_id_created_at_id_idx" ON "messages" ("run_id", "created_at", "id");
--> statement-breakpoint
CREATE INDEX "messages_run_id_recipient_session_id_created_at_id_idx" ON "messages" ("run_id", "recipient_session_id", "created_at", "id");
--> statement-breakpoint
CREATE TABLE "jobs" (
  "id" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "session_id" TEXT,
  "turn_id" TEXT,
  "message_id" TEXT,
  "kind" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "available_at" TEXT NOT NULL,
  "priority" INTEGER NOT NULL,
  "max_attempts" INTEGER NOT NULL,
  "attempts" INTEGER NOT NULL,
  "lease_owner" TEXT,
  "lease_expires_at" TEXT,
  "updated_at" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "run_id"),
  UNIQUE ("run_id", "idempotency_key"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("turn_id", "run_id") REFERENCES "turns" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("message_id", "run_id") REFERENCES "messages" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (attempts >= 0),
  CHECK (max_attempts > 0),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "jobs_run_id_created_at_id_idx" ON "jobs" ("run_id", "created_at", "id");
--> statement-breakpoint
CREATE INDEX "jobs_state_available_at_id_idx" ON "jobs" ("state", "available_at", "id");
--> statement-breakpoint
CREATE INDEX "jobs_state_lease_expires_at_id_idx" ON "jobs" ("state", "lease_expires_at", "id");
--> statement-breakpoint
CREATE TABLE "artifacts" (
  "id" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "task_id" TEXT,
  "session_id" TEXT,
  "producer_session_id" TEXT,
  "created_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "run_id"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("task_id", "run_id") REFERENCES "tasks" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("producer_session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (json_extract(value, '$.id') IS id),
  CHECK (json_extract(value, '$.runId') IS run_id),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "artifacts_run_id_created_at_id_idx" ON "artifacts" ("run_id", "created_at", "id");
--> statement-breakpoint
CREATE TABLE "approvals" (
  "id" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "task_id" TEXT,
  "requester_session_id" TEXT,
  "state" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "run_id"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("task_id", "run_id") REFERENCES "tasks" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("requester_session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (revision >= 0),
  CHECK (json_extract(value, '$.id') IS id),
  CHECK (json_extract(value, '$.runId') IS run_id),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "approvals_run_id_created_at_id_idx" ON "approvals" ("run_id", "created_at", "id");
--> statement-breakpoint
CREATE INDEX "approvals_run_id_state_created_at_id_idx" ON "approvals" ("run_id", "state", "created_at", "id");
--> statement-breakpoint
CREATE TABLE "tool_invocations" (
  "id" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "turn_id" TEXT NOT NULL,
  "task_id" TEXT,
  "approval_request_id" TEXT,
  "idempotency_key" TEXT NOT NULL,
  "updated_at" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "created_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "run_id"),
  UNIQUE ("run_id", "idempotency_key"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("turn_id", "run_id") REFERENCES "turns" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("task_id", "run_id") REFERENCES "tasks" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("approval_request_id", "run_id") REFERENCES "approvals" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (revision >= 0),
  CHECK (json_extract(value, '$.id') IS id),
  CHECK (json_extract(value, '$.runId') IS run_id),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "tool_invocations_run_id_created_at_id_idx" ON "tool_invocations" ("run_id", "created_at", "id");
--> statement-breakpoint
CREATE TABLE "events" (
  "id" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "session_id" TEXT,
  "turn_id" TEXT,
  "task_id" TEXT,
  "actor_session_id" TEXT,
  "type" TEXT NOT NULL,
  "occurred_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "run_id"),
  UNIQUE ("run_id", "sequence"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("turn_id", "run_id") REFERENCES "turns" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("task_id", "run_id") REFERENCES "tasks" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("actor_session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (sequence > 0),
  CHECK (json_extract(value, '$.id') IS id),
  CHECK (json_extract(value, '$.runId') IS run_id),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "events_run_id_occurred_at_id_idx" ON "events" ("run_id", "occurred_at", "id");
--> statement-breakpoint
CREATE TABLE "usage_records" (
  "id" TEXT NOT NULL,
  "run_id" TEXT NOT NULL,
  "session_id" TEXT,
  "turn_id" TEXT,
  "tool_invocation_id" TEXT,
  "recorded_at" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  PRIMARY KEY ("id"),
  UNIQUE ("id", "run_id"),
  FOREIGN KEY ("run_id") REFERENCES "runs" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("session_id", "run_id") REFERENCES "sessions" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("turn_id", "run_id") REFERENCES "turns" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("tool_invocation_id", "run_id") REFERENCES "tool_invocations" ("id", "run_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (json_extract(value, '$.id') IS id),
  CHECK (json_extract(value, '$.runId') IS run_id),
  CHECK (json_valid("value"))
);
--> statement-breakpoint
CREATE INDEX "usage_records_run_id_recorded_at_id_idx" ON "usage_records" ("run_id", "recorded_at", "id");
--> statement-breakpoint
CREATE TRIGGER agent_versions_immutable_update BEFORE UPDATE ON agent_versions BEGIN SELECT RAISE(ABORT, 'agent_versions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER agent_versions_immutable_delete BEFORE DELETE ON agent_versions BEGIN SELECT RAISE(ABORT, 'agent_versions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER swarm_versions_immutable_update BEFORE UPDATE ON swarm_versions BEGIN SELECT RAISE(ABORT, 'swarm_versions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER swarm_versions_immutable_delete BEFORE DELETE ON swarm_versions BEGIN SELECT RAISE(ABORT, 'swarm_versions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER swarm_nodes_immutable_update BEFORE UPDATE ON swarm_nodes BEGIN SELECT RAISE(ABORT, 'swarm_nodes is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER swarm_nodes_immutable_delete BEFORE DELETE ON swarm_nodes BEGIN SELECT RAISE(ABORT, 'swarm_nodes is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER data_connections_immutable_update BEFORE UPDATE ON data_connections BEGIN SELECT RAISE(ABORT, 'data_connections is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER data_connections_immutable_delete BEFORE DELETE ON data_connections BEGIN SELECT RAISE(ABORT, 'data_connections is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER communication_channels_immutable_update BEFORE UPDATE ON communication_channels BEGIN SELECT RAISE(ABORT, 'communication_channels is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER communication_channels_immutable_delete BEFORE DELETE ON communication_channels BEGIN SELECT RAISE(ABORT, 'communication_channels is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER events_immutable_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER events_immutable_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER run_agent_versions_immutable_update BEFORE UPDATE ON run_agent_versions BEGIN SELECT RAISE(ABORT, 'run_agent_versions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER run_agent_versions_immutable_delete BEFORE DELETE ON run_agent_versions BEGIN SELECT RAISE(ABORT, 'run_agent_versions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER runs_immutable_pin BEFORE UPDATE OF swarm_definition_id, swarm_version_id ON runs WHEN NEW.swarm_definition_id IS NOT OLD.swarm_definition_id OR NEW.swarm_version_id IS NOT OLD.swarm_version_id BEGIN SELECT RAISE(ABORT, 'run configuration pins are immutable'); END;
--> statement-breakpoint
CREATE TRIGGER agent_versions_immutable_replace BEFORE INSERT ON agent_versions WHEN EXISTS (SELECT 1 FROM agent_versions WHERE ("definition_id" IS NEW."definition_id" AND "version_id" IS NEW."version_id")) BEGIN SELECT RAISE(ABORT, 'agent_versions cannot replace an existing immutable record'); END;
--> statement-breakpoint
CREATE TRIGGER swarm_versions_immutable_replace BEFORE INSERT ON swarm_versions WHEN EXISTS (SELECT 1 FROM swarm_versions WHERE ("definition_id" IS NEW."definition_id" AND "version_id" IS NEW."version_id")) BEGIN SELECT RAISE(ABORT, 'swarm_versions cannot replace an existing immutable record'); END;
--> statement-breakpoint
CREATE TRIGGER swarm_nodes_immutable_replace BEFORE INSERT ON swarm_nodes WHEN EXISTS (SELECT 1 FROM swarm_nodes WHERE ("swarm_definition_id" IS NEW."swarm_definition_id" AND "swarm_version_id" IS NEW."swarm_version_id" AND "node_id" IS NEW."node_id")) BEGIN SELECT RAISE(ABORT, 'swarm_nodes cannot replace an existing immutable record'); END;
--> statement-breakpoint
CREATE TRIGGER data_connections_immutable_replace BEFORE INSERT ON data_connections WHEN EXISTS (SELECT 1 FROM data_connections WHERE ("swarm_definition_id" IS NEW."swarm_definition_id" AND "swarm_version_id" IS NEW."swarm_version_id" AND "id" IS NEW."id")) BEGIN SELECT RAISE(ABORT, 'data_connections cannot replace an existing immutable record'); END;
--> statement-breakpoint
CREATE TRIGGER communication_channels_immutable_replace BEFORE INSERT ON communication_channels WHEN EXISTS (SELECT 1 FROM communication_channels WHERE ("swarm_definition_id" IS NEW."swarm_definition_id" AND "swarm_version_id" IS NEW."swarm_version_id" AND "id" IS NEW."id")) BEGIN SELECT RAISE(ABORT, 'communication_channels cannot replace an existing immutable record'); END;
--> statement-breakpoint
CREATE TRIGGER events_immutable_replace BEFORE INSERT ON events WHEN EXISTS (SELECT 1 FROM events WHERE ("id" IS NEW."id") OR ("id" IS NEW."id" AND "run_id" IS NEW."run_id") OR ("run_id" IS NEW."run_id" AND "sequence" IS NEW."sequence")) BEGIN SELECT RAISE(ABORT, 'events cannot replace an existing immutable record'); END;
--> statement-breakpoint
CREATE TRIGGER run_agent_versions_immutable_replace BEFORE INSERT ON run_agent_versions WHEN EXISTS (SELECT 1 FROM run_agent_versions WHERE ("run_id" IS NEW."run_id" AND "node_id" IS NEW."node_id") OR ("run_id" IS NEW."run_id" AND "node_id" IS NEW."node_id" AND "definition_id" IS NEW."definition_id" AND "version_id" IS NEW."version_id")) BEGIN SELECT RAISE(ABORT, 'run_agent_versions cannot replace an existing immutable record'); END;
--> statement-breakpoint
CREATE TRIGGER runs_immutable_replace BEFORE INSERT ON runs WHEN EXISTS (SELECT 1 FROM runs WHERE ("id" IS NEW."id") OR ("id" IS NEW."id" AND "swarm_definition_id" IS NEW."swarm_definition_id" AND "swarm_version_id" IS NEW."swarm_version_id")) BEGIN SELECT RAISE(ABORT, 'runs cannot replace an existing immutable record'); END;
--> statement-breakpoint
CREATE TRIGGER runs_immutable_config BEFORE UPDATE OF value ON runs WHEN json_extract(NEW.value, '$.swarm') IS NOT json_extract(OLD.value, '$.swarm') OR json_extract(NEW.value, '$.agentVersions') IS NOT json_extract(OLD.value, '$.agentVersions') OR json_extract(NEW.value, '$.inputs') IS NOT json_extract(OLD.value, '$.inputs') OR json_extract(NEW.value, '$.limits') IS NOT json_extract(OLD.value, '$.limits') OR json_extract(NEW.value, '$.createdAt') IS NOT json_extract(OLD.value, '$.createdAt') BEGIN SELECT RAISE(ABORT, 'run configuration is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER run_agent_versions_validate_insert BEFORE INSERT ON run_agent_versions
WHEN NOT EXISTS (
 SELECT 1 FROM runs r JOIN swarm_nodes n
 ON n.swarm_definition_id = r.swarm_definition_id AND n.swarm_version_id = r.swarm_version_id
 WHERE r.id = NEW.run_id AND n.node_id = NEW.node_id AND n.kind = 'agent'
 AND n.agent_definition_id = NEW.definition_id AND n.agent_version_id = NEW.version_id
 AND EXISTS (
  SELECT 1 FROM json_each(r.value, '$.agentVersions') pin
  WHERE json_extract(pin.value, '$.nodeId') = NEW.node_id
  AND json_extract(pin.value, '$.definition.definitionId') = NEW.definition_id
  AND json_extract(pin.value, '$.definition.versionId') = NEW.version_id
 )
)
BEGIN SELECT RAISE(ABORT, 'agent pin must match the immutable run and swarm node'); END;
