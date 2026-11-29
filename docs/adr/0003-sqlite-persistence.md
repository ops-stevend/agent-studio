# ADR 0003: SQLite repositories, immutable history, and checked migrations

Status: implemented for SWARM-003; milestone acceptance is tracked separately in
`docs/IMPLEMENTATION_STATUS.md`.

## Decision

Use pinned stable Drizzle ORM `0.45.4` with `better-sqlite3` `13.2.0`. The
`node:sqlite` Drizzle adapter considered during implementation required the
Drizzle 1.0 release-candidate line; retain the stable ORM line and its synchronous
adapter. Native `better-sqlite3` installation requires a compatible prebuilt
binary or native build toolchain.

Declare typed tables in `packages/database/src/schema.ts` and keep reviewed SQL
migrations in `packages/database/migrations/`. The initial migration is manually
maintained checked-in SQL, including constraints and triggers. There is no
Drizzle Kit generation command or Drizzle-managed migration journal. Our runner
records filename, SHA-256 checksum, and UTC application time in
`_swarm_migrations`, verifies applied files, and rejects missing historical files.
Schema changes require new migrations and matching schema/test updates.

Configure each connection with foreign keys, recursive triggers, a 5,000 ms busy
timeout, and `synchronous = FULL`; file databases use WAL. Recursive triggers
ensure SQLite's implicit deletes during `REPLACE` still invoke history guards.
Explicit insert guards also reject replacement of existing immutable records.
Use synchronous immediate transactions, with nested repository transactions
using SQLite savepoints. Reject async callbacks and Promise results; external
work must happen outside a database transaction.

## Versioning and integrity

Keep mutable draft/owner records separate from published agent/swarm versions.
Publication inserts the immutable version and normalized graph nodes, typed data
connections, and directional communication channels in one transaction. Editing
a published version creates a draft with a new owner revision. Compare expected
revisions before updates; stale writes fail with `ConflictError`. Archival and
draft deletion preserve published versions and execution history.

Enforce history protections in SQLite as well as repository code: published
versions, their normalized graph records, run agent pins, and execution events
reject update/delete/replacement. Runs preserve their identity, version pins,
inputs, limits, and creation time while allowing execution state updates.
Foreign keys restrict orphaned and cross-run relationships. JSON checks tie
record identity and run swarm references to relational columns. A pin insert
trigger verifies each run agent pin against both its published swarm node and
the run's JSON pins; run creation also requires the complete exact pin set through
`createRunSnapshot`. Direct SQL is not a substitute for repository validation.

Persist domain JSON alongside indexed relationship/status/time columns rather
than flattening every configurable field. Parse records through domain schemas.
Keep credential metadata and opaque store locators in strict reference records;
no secret values belong in them. Secret retrieval/storage remains SWARM-014.

## Queries and transactional boundaries

Use keyset pagination with explicit stable ordering:

| Repository query          | Ascending order / cursor                                        |
| ------------------------- | --------------------------------------------------------------- |
| Definitions               | Definition ID, lexicographically                                |
| Published version history | Version ID, lexicographically                                   |
| Workspaces                | Workspace ID, lexicographically                                 |
| Runtime records           | Creation timestamp and ID; usage uses recorded timestamp and ID |
| Messages                  | Creation timestamp and ID                                       |
| Pending jobs              | Availability timestamp and ID                                   |
| Execution events          | Per-run sequence                                                |

Version-history pagination does not imply chronological ordering. Runtime cursors
encode the timestamp/ID pair; message/job cursors expose that pair as typed
objects. Indexed queries cover run history, messages, events, and pending jobs.
Timestamps are UTC domain values; repository-generated timestamps use
`toISOString()`.

Create a routed message and its optional activation job atomically. Job
idempotency is scoped by run/key and rejects changed content. Allocate a run's
next event sequence and append its journal record within one transaction. These
primitives can be composed in an outer synchronous transaction.

## Consequences and limits

SQLite is the authoritative local database. Backups use SQLite's online backup
API; migration checksums and rejection of unavailable migrations make schema
drift and older-binary startup failures explicit. See
[backup and recovery](../BACKUP_RECOVERY.md) for commands and preservation steps.

This milestone persists jobs and provides candidate queries. Claiming, leases,
retry execution, recovery scheduling, routing authorization, and provider work
remain later engine milestones. Stored priority and lease fields do not implement
a scheduler; candidate lookup orders by availability and ID. Persistence does not
authenticate model-supplied identities or authorize an operation. Artifact metadata
does not implement artifact byte storage. Database/backup permissions reduce
filesystem exposure but provide no encryption.
