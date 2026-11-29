# Database migration, backup, and recovery

SWARM-003 stores definitions and execution records in local SQLite. Run these
commands from the repository root with the documented Node/pnpm toolchain and
dependencies installed:

```sh
pnpm db:migrate
pnpm db:backup backups/before-upgrade.sqlite
```

Both commands build workspace packages first. The CLI reads the repository-root
`.env`; existing process environment variables take precedence. Set
`SWARM_DATABASE_PATH` to choose the source database. Its default is
`.swarm/studio.sqlite`. Relative database paths and backup destinations resolve
against the repository root, including when pnpm runs the package CLI from
`packages/database`.

## Migrations and upgrades

`pnpm db:migrate` creates a missing database and applies pending checked-in SQL
migrations. Normal server startup also migrates through `openDatabase`. Back up
an existing database before starting a new application version.

Migration files live in `packages/database/migrations/`, beginning with
`0000_initial.sql`. The runner sorts numbered filenames and records each file's
SHA-256 checksum and UTC application time in `_swarm_migrations`. Each migration
and its journal entry commit in one immediate transaction; a concurrent migrator
rechecks the journal after obtaining the write lock. Already applied files are
verified and skipped.

Never edit an applied migration or manually rewrite the journal to suppress a
failure. Add a new migration for schema changes. A checksum mismatch fails
startup/migration. A database whose journal names a migration absent from the
application also fails, protecting against opening a newer database with an older
binary. There is no automatic downgrade or silent replacement of an incompatible
schema. Stop the application, preserve the database, and use the matching
application version or recover a compatible backup before retrying.

## Backups

`pnpm db:backup backups/name.sqlite` uses SQLite's online backup API and includes
committed data still held in the write-ahead log. Do not copy only a running
database's main file: committed records may still reside in its `-wal` sidecar.
The CLI requires an existing source and opens it without applying migrations.
Backing up a missing source fails instead of creating an empty database.

The destination must be a different, previously unused path. Existing files are
never overwritten; destination creation uses exclusive file creation. Use a unique
name for each backup. If an operation fails, do not treat a file at that destination
as a successful backup; preserve it for diagnosis and retry with a new path.
Success is reported only after the online backup completes.

New database and backup directories are requested with mode `0700`; existing
directory permissions are not changed. Database files are set to `0600` on open,
and backup files are created with `0600`. Keep parent directories private, including
when choosing a custom path. These permissions do not encrypt database contents.
`.swarm/`, `/backups/`, SQLite/database files, and their WAL/shared-memory sidecars
are ignored by Git. Keep backups outside version control and protect them like
the original data.

## Recovery without overwriting the original

There is no restore CLI. Use this manual procedure:

1. Stop all application processes and database clients before recovery. Preserve
   the original database together with any `-wal` and `-shm` files under their
   existing names and path. Do not delete sidecars or combine them with a backup.
2. Keep the successful online backup unchanged. Copy that backup file to a new,
   unused recovery database path in a private directory. The recovery path must
   have no existing database or sidecars. Restrict the copied file to `0600`.
3. Point `SWARM_DATABASE_PATH` at the recovery copy. With the application still
   stopped, run `pnpm db:migrate` using the intended compatible application version.
   This checks journal compatibility and applies any pending migrations to the
   copy. It is not a general corruption/integrity check.
4. Start the application against the recovery copy and verify expected definitions
   and historical records. Preserve both the source backup and the original
   database until recovery has been reviewed. Reverting means stopping all clients
   and pointing configuration back at the preserved original with its matching
   application version; do not mix files from the two databases.

Backups contain database records and artifact metadata, not workspace files,
artifact bytes, or external credentials. SWARM-003 stores credential references
only; an OS keychain/protected-file secret-store implementation remains later
work in SWARM-014. Plan separate recovery for those external resources as they
are implemented.
