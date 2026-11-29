# SWARM-003 completion report

Status: implemented and independently accepted. Final GitHub CI and merge status
are recorded in PR#4 and the implementation tracker.

## Implementation and decisions

Implemented 22 Drizzle/SQLite tables with checked-in transactional migrations,
checksums, indexed references, composite foreign keys, and immutable history guards.
Agent/swarm repositories support drafts, optimistic revisions, publishing, version
history, editing published versions into new drafts, archival, and bounded pages.
Published graph nodes/connections/channels and exact runtime pins are durable.

Runtime repositories persist runs, sessions, turns, tasks, artifacts, approvals,
tool invocations, and usage. Mutable records use revision-based compare-and-swap.
Message routing and activation-job insertion commit together; jobs use durable
idempotency keys; the event journal uses transactional per-run sequences.

Added canonical workspace registration, typed settings, metadata-only credential
references, WAL-safe backup/migration CLI commands, and actual database startup
and shutdown in the Fastify host. Shared packages build before dev/test/typecheck
so clean checkouts resolve their runtime modules and declarations.

Major files: `packages/database/**`, server startup/configuration, root scripts
and lockfile, Playwright database isolation, DATA_MODEL, backup/recovery guide,
ADR0003, and this milestone's review/status documents.

Stable Drizzle0.45.4 and better-sqlite3 13.2.0 avoid depending on a release-candidate
node:sqlite adapter. Explicit SQL is used where transactional CAS/trigger behavior
is clearer; typed Drizzle schema/query APIs remain the shared database contract.

## Verification

| Verification                | Result                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Root unit/integration suite | 93 passed, including26 isolated database tests                                                                      |
| Strict types                | Apps, packages, domain/database tests, and tooling passed                                                           |
| Production build            | All workspace builds passed                                                                                         |
| Chromium E2E                | Two cases passed with actual SQLite-backed server startup                                                           |
| Independent review          | ACCEPTED; four reproduced findings fixed and retested                                                               |
| Backup/recovery             | Actual CLI `.env` path resolution, committed WAL backup marker, no overwrite, and missing-source rejection verified |

Review corrected REPLACE bypasses of immutable-history triggers, JSON/relational
run-pin divergence, CLI backup path/source behavior, and mixed-precision history
ordering. The queue test fixture was updated to include normalized published nodes
required by the strengthened foreign keys and insert guards; no assertion or
constraint was weakened.

## Acceptance criteria

All eight criteria met: restart-persistent definitions, immutable published
versions, exact historical references, fresh migrations, stale-update conflicts,
multi-record rollback, referential integrity, and passing existing/database tests.
The independent review records concrete source and probe evidence.

## Limitations and next step

The queue is durable storage; execution claiming, leases, fairness, recovery, and
agent scheduling remain SWARM-009. Actual credential secrets remain SWARM-014.
Definitions/version pages sort by IDs, while execution history uses canonical
timestamps plus IDs and events use sequence numbers. Repository access assumes
trusted application services; authentication and action authorization are later
engine/service responsibilities. SQLite remains single-host/local-first.

Next: complete the first-three-milestone architecture checkpoint and implement
SWARM-004's application shell using actual database counts and explicit empty states.
