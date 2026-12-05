# SWARM-010 independent database and domain review

Review date: 2026-12-04. Scope: migration 0002; database queue/runtime/schema;
domain orchestration proposals, task lifecycle and runtime invocation contract.
Production sources were read only. Added independent deterministic probes in
`packages/database/tests/review-010-probes.test.ts`.

## Verdict

Accepted for this review scope. No blocking or nonblocking correctness finding
was established. This is not acceptance of the full milestone: engine action
authorization, approval continuation, API/UI behavior and full integration remain
the lead and other independent reviewers' gates. No live provider was tested.

## Evidence

- `queue.ts` allocates recipient acceptance sequences inside immediate SQLite
  transactions, retains acceptance history, and returns existing delivery state
  on semantic duplicate messages. State/timestamp delivery changes are excluded
  from duplicate comparison; changed content and task associations conflict.
- `0002_agent_collaboration.sql` protects acceptance identity, sequence and task
  association against mutation/deletion/replacement. Turn assignment checks the
  persisted recipient session, run, task and correlation. Independent SQL probes
  confirmed sequence rewriting, wrong-correlation assignment, deletion and
  replacement fail without changing the inbox; foreign-key checks remain clean.
- Assignment selects eligible task/correlation rows before pagination bounds.
  Message assignment alone marks delivery, while a successful fenced lease commit
  marks processing. An independent probe writes an earlier result effect and then
  throws: the earlier effect rolls back, inbound work stays delivered, the lease
  stays running, and failure releases the assignment. Existing tests cover expired
  lease fencing, restart, processed-message replay, task isolation, and atomic
  interrupted-outcome reconciliation including foreign-message rejection.
- Rejection audits have persisted session/run references, bounded metadata and
  reasons, stable timestamp/ID pagination, and update/delete/replace guards.
  Existing tests explicitly record audits after rollback of denied effects.
  The caller remains responsible for recording outside its failed transaction;
  this primitive does not claim autonomous authorization or audit orchestration.
- `runtime.ts` pins task requester, parent, requirements, criteria and limits;
  validates persisted identities, parent run, artifact run/task/checksum/MIME,
  original-requester review findings and append-only findings; enforces legal
  state changes, exact revision increments and revision bounds. Updates use
  revision compare-and-swap. An independent second-connection probe confirmed a
  stale writer and changed requester cannot overwrite current task state.
- Domain action parsing uses strict discriminated objects and pre/post-default
  JSON bounds, rejects engine-owned fields and hostile/non-JSON structures, and
  bounds aggregate batches. Exported JSON Schema is explicitly structural
  metadata; privileged execution must still use the bounded proposal parser.
  Tests cover all 13 actions, forged identities/verdict/revision/timestamps,
  malformed nested findings, getters, cycles, depth and aggregate limits.
- Migration 0002 adds new tables without modifying historical migrations.
  Drizzle declarations match the new repository-facing columns, keys, indexes
  and relationships. Immutable-history and association triggers remain SQL
  migration enforcement, consistent with existing repository architecture.

## Verification

- `pnpm exec vitest run packages/database/tests/review-010-probes.test.ts packages/database/tests/queue.test.ts packages/database/tests/runtime.test.ts packages/domain/tests/orchestration-actions.test.ts`:
  **30 passed in 4 files**.
- `pnpm exec eslint packages/database/tests/review-010-probes.test.ts`: passed.
- `pnpm exec vitest run packages/database/tests packages/domain/tests/orchestration-actions.test.ts`:
  final run **56 passed in 8 files** at default timeouts.
- The first broader run had one existing CLI subprocess test exceed its 5-second
  timeout (55 passed). Its isolated rerun with a 15-second ceiling passed in
  2.15 seconds; the complete unchanged command then passed at default timeouts
  in 4.64 seconds. No timeout or production change was made to obtain acceptance.
- No package builds or browser sessions were started by this reviewer.

## Findings and limitations

No finding IDs issued. Repository methods are trusted persistence primitives;
requester/assignee action authority and run/agent effective review-limit selection
must also be established by the engine review. Tests here use deterministic local
SQLite and simulated execution only. The next specification is SWARM-011 after
the lead completes the remaining SWARM-010 acceptance gates.
