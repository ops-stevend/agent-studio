# database

SWARM-003 SQLite persistence for provider-independent domain records, using
Drizzle ORM `0.45.4` and `better-sqlite3` `13.2.0`.

## Public interfaces

- `openDatabase(path)` returns the typed Drizzle database, SQLite connection,
  synchronous `transaction` wrapper, and `close`. It migrates by default; pass
  `{ migrate: false }` to skip migrations. `:memory:` supports isolated tests.
- `DefinitionRepository` creates/updates drafts, publishes agent/swarm versions,
  creates drafts from published versions, archives definitions, deletes drafts,
  and lists definitions/history. Record getters expose owner revisions for
  optimistic updates. Published getters return deeply frozen values.
- `RuntimeRepository` stores runs, sessions, turns, tasks, artifacts, approvals,
  tool invocations, and usage. Runs require the exact published swarm and agent
  pins. Mutable execution records use explicit expected revisions.
- `QueueRepository` persists jobs, atomically routes a message with an optional
  activation job, appends sequenced execution events, and queries those records.
- `ConfigurationRepository` stores canonical existing workspace directories,
  revisioned application settings, and credential references. Credential records
  hold metadata/store locators only; secret-store implementation is SWARM-014.
- `migrateDatabase` applies checked-in SQL with a checksum journal;
  `backupDatabase` creates a new file through SQLite's online backup API.
- `ConflictError`, `NotFoundError`, and `ValidationError` identify repository
  failures. `databaseSchema` exports Drizzle table definitions.

Connections enable foreign keys, recursive triggers, a 5,000 ms busy timeout,
and `synchronous = FULL`; file databases use WAL. Transactions are immediate and
synchronous; nested calls use savepoints. Do not await inside a transaction or
return a Promise. A thrown error rolls back its transactional writes.

Published versions, graph records, run agent pins, and execution events have SQL
update/delete/replacement guards. Runs keep immutable configuration and relational
version references. Expected revisions prevent silent overwrites. Definition
archival and draft removal retain published history.

## Pagination

Definitions and workspaces use ascending lexicographic IDs; version history uses
ascending version IDs, not publication time. Runtime lists use ascending creation
timestamp and ID (usage uses recorded timestamp). Messages use creation timestamp
and ID, pending jobs use availability timestamp and ID, and events use per-run
sequence. Reuse the returned cursor with the same query scope. Pending-job lookup
returns candidates and accepts an `after` pair; it does not claim or execute work.

Definition pages default to 50 and allow up to 100 records. Runtime,
configuration workspace, and queue queries default to 50 and allow up to 200.

## Operations and verification

From the repository root:

```sh
pnpm db:migrate
pnpm db:backup backups/name.sqlite
pnpm test
```

The CLI reads root `.env` and `SWARM_DATABASE_PATH` (default
`.swarm/studio.sqlite`); relative database/backup paths resolve at the repository
root. Backup destinations must not exist and a missing source fails. See
[backup and recovery](../../docs/BACKUP_RECOVERY.md) for migration compatibility,
WAL-safe backup, permissions, and manual recovery. See
[ADR 0003](../../docs/adr/0003-sqlite-persistence.md) for design decisions.

Tests under `tests/` use isolated temporary SQLite databases and test actual
repositories/CLI behavior. They do not verify AI providers or a running scheduler.
Lease claiming, retries, execution recovery, and authorization remain later
milestones; this package supplies persistence primitives only.
