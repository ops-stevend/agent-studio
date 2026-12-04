# SWARM-009 independent database review

Verdict: **ACCEPTED after remediation of SW009-DB-R1**. No database
production files or database tests were authored or modified by this reviewer.

## Scope

Reviewed the saved specification/plan and database additions: migration
`0001_durable_execution.sql`, Drizzle schema, queue claiming/leases/retries and
reconciliation, immutable snapshots and checkpoint revisions, synchronous
transaction handling, existing composite foreign keys, and database tests.
This is independent of the database implementer and complements the engine and
application integration reviews. Full release verification belongs to the lead.

## SW009-DB-R1 — Moderate — Unicode key ordering breaks semantic deduplication

- Locations: `packages/database/src/queue.ts:61–70` and
  `packages/database/src/execution-store.ts:31–45`.
- Both canonicalizers sorted object keys with `localeCompare`. Distinct keys
  U+00E9 (`é`) and U+0065 U+0301 (decomposed `é`) compare equal under that
  collation. Stable sorting therefore retains their incoming insertion order.
- Reproduction against actual source and an isolated in-memory database:
  `recordDelivery('run-a', 'logical', { '\u00e9': 1, 'e\u0301': 2 }, timestamp)`
  records successfully. Retrying that same key/content with the two properties
  inserted in reverse order throws `Delivery key has different content` instead
  of returning `false`. Values and exact property names have not changed.
- Impact: legitimate replay of semantically identical arbitrary JSON can be
  rejected. The same canonicalization affects job idempotency and snapshot
  identity checks. This contradicts insertion-order-independent comparison.
- Required correction: use a locale-independent total ordering of exact property
  names, without Unicode normalization or key merging; cover delivery, job and
  snapshot comparisons with reversed equivalent-collation keys.
- Correction: both object-key canonicalizers now compare exact strings using
  JavaScript's total code-unit ordering; snapshot agent reference ordering uses
  the same approach. Distinct Unicode spellings remain distinct data keys.
- Independent recheck: the original direct-source probe now returns `false` for
  the reordered receipt instead of throwing. Forged snapshots and direct SQL
  delete/replace attempts continue to fail. Regression fixtures cover job,
  delivery and snapshot comparisons and explicitly establish that the Unicode
  keys are distinct yet compare equal under locale collation. The final targeted
  durability suite passes 12/12.
- Status: **remediated and independently verified**.

## Persistence and scheduling assessment

- Claims acquire an immediate SQLite write transaction before counting active
  jobs and selecting/updating a candidate. Global, per-run and session slot
  constraints share this lock. Claiming accepts only queued/running runs;
  pausing work drains existing leases without claiming more work.
- Session turn sequence is checked independently of job lexical ordering and
  retry availability, so a later turn cannot overtake an unresolved earlier turn
  while it is in backoff or interrupted.
- The persisted monotonic dispatch sequence orders least-recently-dispatched
  runs before priority/time/ID tie-breaks within their next candidate. Tests
  verify alternating runs across a database reopen with identical timestamps.
- Heartbeats, completion, retry and failure re-read state/owner/generation and
  require an unexpired deadline. Exact-deadline expiry is rejected. Expiry,
  cancellation, retry/failure and reconciliation revoke old ownership; reclaim
  increments generation. A stale worker cannot commit after cancellation or a
  later claim, even when its owner string is reused.
- `commitLease` applies result effects and job completion within the same
  transaction. Nested checkpoint/delivery changes roll back on invalid routing.
  Async callbacks and Promise-returning callbacks are rejected; transactions do
  not span awaited runtime calls.
- Retry delays are validated and attempts remain bounded. Recovery queue methods
  preserve interrupted status until the trusted engine explicitly establishes
  replay safety; reconciliation cannot reopen already completed jobs.
- Snapshot creation re-resolves exact stored run pins and compares the complete
  supplied definition content. Checkpoint updates use compare-and-swap revisions
  and return fresh parsed JSON. SQL triggers reject snapshot mutation, deletion
  and replacement, and reject logical-delivery mutation/replacement/deletion.
- Migration 0001 extends the existing schema; the checksummed 0000 migration is
  unchanged. Migration checks, transactional application, WAL/full synchronous
  mode, foreign keys and recursive immutable-history triggers remain in effect.

## Independent verification

- `vitest run packages/database/tests/durable-execution.test.ts packages/database/tests/queue.test.ts packages/database/tests/definitions.test.ts packages/database/tests/runtime.test.ts`:
  **30/30 passed** across four files.
- `vitest run packages/database/tests/configuration.test.ts`: **5/5 passed**.
- After the canonical source fix, independently reran all five listed files:
  **37/37 passed**. After inspecting the explicit Unicode fixture assertions,
  independently reran the durability file again: **12/12 passed**.
- Temporary source probe `/tmp/swarm009-database-review-probe.mts`: forged snapshot
  rejected; direct snapshot DELETE and INSERT OR REPLACE rejected; Unicode
  property-order false conflict reproduced before the fix and verified resolved
  afterward. The probe uses only an isolated
  in-memory database and leaves production data unchanged.

## Limits

These checks establish deterministic SQLite behavior and two-connection fencing;
they do not claim large-history load performance or external side-effect exactly
once semantics. Unbounded historical checkpoint enumeration is already recorded
in the application integration review. Runtime authorization and replay-safety
classification remain engine responsibilities, outside these storage primitives.
