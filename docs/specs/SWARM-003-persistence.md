# SWARM-003 — Persistence, Repositories and Versioning

## Objective

Implement SQLite-backed persistence for design-time and runtime entities defined in SWARM-002.

## Requirements

Implement Drizzle schema, migrations and repository interfaces for:

- Agent definitions and immutable versions.
- Swarm definitions and immutable versions.
- Agent instances and connections.
- Communication policies.
- Workspaces.
- Runs and agent sessions.
- Tasks and agent turns.
- Messages.
- Durable jobs.
- Execution events.
- Artifacts.
- Approval requests.
- Tool invocations.
- Usage records.
- Application settings and credential references.

## Versioning behavior

Support draft editing, publishing and revision history.

Published versions are immutable. Editing a published definition creates a new draft revision.

Every run references an immutable swarm version and exact agent definition versions.

Changing or deleting a draft must not alter historical executions.

Implement optimistic concurrency controls to prevent silent overwrites.

## Persistence requirements

- Enable SQLite foreign keys.
- Configure WAL mode and an appropriate busy timeout.
- Implement transactional writes.
- Use indexed queries for run history, messages, events and pending jobs.
- Store UTC timestamps consistently.
- Implement schema migration commands.
- Preserve execution history when definitions are archived.
- Provide cursor-based pagination where potentially large records are queried.
- Store secrets outside ordinary database records, using credential references.
- Implement an append-only execution event journal.
- Establish transactional boundaries for jobs and message routing.

Implement repository tests using isolated temporary databases.

Do not rely on browser local storage as the authoritative project database.

## Acceptance criteria

- Agent and swarm definitions survive application restarts.
- Published versions cannot be mutated.
- Historical runs retain exact configuration references.
- Database migrations work against a fresh database.
- Concurrent stale updates produce a conflict.
- Multi-record transactional operations either fully succeed or roll back.
- Referential integrity prevents orphaned execution records.
- Database tests and existing tests pass.

Update DATA_MODEL.md and document backup and migration procedures.
