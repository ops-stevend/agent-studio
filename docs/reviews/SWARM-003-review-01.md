# SWARM-003 independent review 01

Date: 2026-11-28. Reviewer: independent persistence review agent.

Final verdict: **ACCEPTED** for persistence implementation after remediation and independent verification below. Initial verdict was CHANGES REQUIRED. Review covers the saved SWARM-003 specification, master instructions, architecture/data/security/execution/testing documents, database sources and migration, all database tests, and server database startup. Final project documentation and full workspace checks remain the lead's responsibility.

## Findings

### R1 — Major (P1): replacement writes bypass immutable storage triggers

`packages/database/src/connection.ts` does not enable SQLite `recursive_triggers`. Its default value is 0. SQLite replacement conflict handling therefore deletes the existing row without invoking its delete trigger. The migration's UPDATE/DELETE immutability guards cannot stop `INSERT OR REPLACE`.

Independently reproduced against the built package with isolated in-memory databases:

- Publish an unreferenced agent version, clone its JSON, alter instructions, and execute `INSERT OR REPLACE INTO agent_versions (definition_id, version_id, value, created_at) VALUES (?, ?, ?, ?)`. The subsequent repository read returns the changed instructions for the same published version ID.
- Append an event and execute `INSERT OR REPLACE INTO events SELECT id,run_id,sequence,session_id,turn_id,task_id,actor_session_id,'mutated',occurred_at,json_set(value,'$.type','mutated') FROM events WHERE id='e'`. The journal returns the mutated event.
- Referenced agent versions happened to be protected by RESTRICT foreign keys, but unreferenced published versions and journal events remain vulnerable.

Enable recursive triggers for each application connection and add replacement regressions for published versions and events. Published immutability and append-only journal requirements are unmet until fixed.

### R2 — Major (P2): normalized run pins can disagree with authoritative JSON

The migration protects scalar `runs.swarm_definition_id` / `swarm_version_id` updates and normalized agent pin rows, but only checks `runs.value.id`. Repository reads consume the JSON.

After creating a valid run, this independently reproduced write succeeds:

```sql
UPDATE runs SET value=json_set(value,
  '$.swarm.versionId','missing-version',
  '$.agentVersions[0].definition.versionId','missing-version')
WHERE id='r';
```

`RuntimeRepository.get('swarm_run','r')` then returns both nonexistent version references, while `PRAGMA foreign_key_check` returns no violations. The repository update method does reject pinned field edits; the gap is the claimed database-level immutable storage protection. Guard JSON pin changes and enforce consistency between JSON and normalized references. The same general duplication pattern should be considered wherever callers read JSON instead of normalized columns.

### R3 — Major (P1): backup CLI can select the wrong database and report empty backups as successful

The server loads root `.env` through `apps/server/src/config.ts`, whereas `packages/database/src/cli.ts` reads only `process.env.SWARM_DATABASE_PATH`. A path configured in the documented root `.env` is therefore ignored by migration and backup commands, potentially selecting the unused default database.

Additionally, backup mode uses writable `openDatabase(path,{migrate:false})`, which creates a missing source file. Independent invocation with a nonexistent `/tmp/swarm-review-003-missing-source.sqlite` source exited 0 and printed `Backup created: /tmp/swarm-review-003-empty-backup.sqlite`. A typo or the environment mismatch can produce a successful empty backup without protecting application data.

Use the same root environment/path resolution as startup. Require backup sources to exist and validate expected database metadata/schema before reporting success. Add CLI coverage for root `.env` overrides and missing sources.

### R4 — Minor (P2): runtime history timestamps are not normalized before lexicographic indexing

`RuntimeRepository` stores accepted timestamp strings unchanged. The domain accepts UTC ISO timestamps both with and without fractional seconds. An isolated run-history probe inserted `2026-11-28T20:00:00.000Z`, `2026-11-28T20:00:00.001Z`, and `2026-11-28T20:00:00Z`. The no-fraction record sorted last, after the later `.001Z` instant. Queue jobs/messages already normalize their sortable timestamp fields, but runtime records and configuration timestamps do not.

Normalize stored timestamps consistently, preserving agreement between serialized values and indexed columns, and add mixed-precision chronological history coverage. Cursor ties should continue to use the ID discriminator.

## Positive evidence and scope

Static inspection confirms WAL, foreign keys, a 5000 ms busy timeout, synchronous FULL durability, immediate transactions, parameterized values with fixed table allowlists, draft CAS revisions, frozen published reads, transactional publication graphs, exact run snapshot pin matching, same-run composite foreign keys, indexed cursor queries, monotonic per-run event allocation, transactional message/job routing, checksum-verified migration application, and online WAL-aware backups.

Tests cover close/reopen durability, stale updates from separate connections, graph publication rollback, execution rollback, cross-run rejection, same-timestamp cursors, credential metadata schemas, backup destination protection, and migration checksum rejection. No live provider integration is part of this milestone. No browser tests, clean-copy builds, implementation edits, or Git mutations were performed by this reviewer.

## Verification

- Independent isolated SQLite/CLI probes above: findings reproduced against built database package.
- `pnpm exec vitest run packages/database/tests`: **4 files, 25 tests passed**, independently run at 19:00:22 (4.14 s); this is the pre-remediation baseline, not proof of fixes.
- Root full checks and server/browser verification: owned by lead; not independently claimed here.

## Remediation and final verification

All four reproduced findings are resolved:

- R1: connections enable `recursive_triggers`; immutable tables also have BEFORE INSERT collision guards. Regression tests reject replacement of published agent versions and journal events. Independent source probes confirmed rejection of both replacement writes.
- R2: run JSON/scalar swarm reference CHECK constraints and an immutable configuration trigger reject JSON pin changes. Normalized agent pins must match the immutable run and its published swarm node. Independent source probes confirmed both JSON version mutation rejection and preservation of the original repository-visible pins. New fixture graph-node inserts satisfy the strengthened invariant rather than weakening the guard.
- R3: CLI now loads root `.env`, resolves database/destination paths from that root, and refuses absent backup sources. The new CLI regression creates an isolated package copy, loads a nondefault path from `.env`, migrates it, backs up a persisted marker, verifies the restored marker, and checks that missing-source backup creates neither source nor destination. This test passed independently. A direct source CLI missing-source invocation also exited 1.
- R4: runtime indexed timestamps normalize with `toISOString()`. Serialized UTC timestamps may retain their original precision; indexed comparisons and emitted cursors use canonical columns. The new mixed-precision history regression and independent source chronology probe passed.

Final independent command: `pnpm exec vitest run packages/database/tests` — **5 files, 26 tests passed**, start 19:02:37, duration 3.46 s. An intermediate rerun caught six queue fixture failures after the new pin invariant; these were corrected by supplying the published graph nodes, and the complete final suite passed.

| SWARM-003 acceptance criterion                            | Independent evidence                                                                                                  |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Definitions survive restarts                              | Definition close/reopen tests                                                                                         |
| Published versions cannot be mutated                      | Frozen reads, update/delete/replacement guards and tests                                                              |
| Historical runs retain exact references                   | Snapshot validation, source-edit/archive/reopen tests, pin mutation probes                                            |
| Fresh database migrations work                            | All temporary DB tests and actual CLI migration test                                                                  |
| Stale concurrent updates conflict                         | Separate-connection definition/runtime CAS tests                                                                      |
| Multi-record operations roll back                         | Publication, runtime, and routed-message/job rollback tests                                                           |
| Referential integrity prevents orphaned execution records | Composite same-run foreign keys, missing/cross-run tests, pin validation trigger                                      |
| Database and existing tests pass                          | Database 26/26 independently passed; existing workspace suite is lead-owned and must pass before milestone acceptance |

No unresolved persistence review findings remain. Full milestone acceptance still requires the lead's complete workspace checks and final documentation. Next specification: SWARM-004.
