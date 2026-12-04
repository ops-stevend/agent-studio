# SWARM-009 independent engine review

Verdict: **ACCEPTED** (final independent engine review; all reported findings resolved).

Reviewed the saved SWARM-009 specification, implementation review prompt,
architecture/execution semantics, checkpoint/runtime error contracts, actual engine
implementation, and existing engine tests. This reviewer authored the queue/store
implementation, but did not author the engine. Database FIFO remediation requested
separately is outside the independent engine verdict.

## R1 — Major (resolved): reconciliation does not resolve interrupted queue records

- Requirement: durable restart recovery; explicit reconciliation of uncertain work.
- Location: `packages/engine/src/execution-engine.ts:739` and `:760–779`.
- `reconcile(...completed)` completes the interrupted turn and routes outputs but
  leaves the original durable job interrupted. A later `recover()` revisits it,
  including when the run has completed, and unconditionally changes its session to
  interrupted. Completed sessions reject that lifecycle transition.
- Evidence: independent probe `review: recovery remains idempotent after uncertain
reconciliation completes` first completes reconciliation and execution, then
  `recover()` throws `Illegal agent session transition: completed -> interrupted`.
- Expected: reconciliation atomically resolves the job with turn/result routing;
  recovery ignores resolved and terminal work and is idempotent across restarts.
- Correction: add a trusted, guarded queue reconciliation primitive and resolve the
  queue record in the same transaction; recovery must not mutate terminal sessions.
- Verification: keep the probe; recover repeatedly before/after process restart,
  after completed/failed/cancelled reconciliation, with no replay or output changes.

## R2 — Major (original reproduction resolved): all-terminal completion ignores nodes missing their entire input bundle

- Requirement: declared completion conditions, no false success for stalled work.
- Location: `packages/engine/src/execution-engine.ts:568–578`.
- `allTerminal` filters out every node with zero activations. Missing required input
  is represented only by present pending input records, so a node whose entire
  required bundle is absent contributes neither waiting state nor required work.
  Another node finishing causes success and completes the never-run session.
- Evidence: independent probe supplies node a's required input, leaves node b's
  required input unsupplied via an optional public binding, and uses `all_terminal`.
  The engine returns completed after only a executes; the probe rejects success.
- Expected: required unfulfilled nodes must yield waiting/deadlock diagnostics,
  unless explicit branching/skipping semantics establish that they are inapplicable.
- Correction: model expected required work separately from arrival buffers and
  evaluated activations; define terminal/skipped node evidence and inspect missing
  required ports even when there are no arrival records.
- Verification: keep the probe and cover entirely missing bundles, partial bundles,
  manual/message triggers, and conditional branches without manufacturing success.

## R3 — Major (resolved): exclusive router branches cannot finish with all-terminal completion

- Requirement: conditional execution behaves correctly; completion represents
  required eligible work rather than requiring mutually exclusive paths to run.
- Location: `packages/engine/src/execution-engine.ts:575` and `:590–594`.
- The R2 correction requires every node to have completed, including branches
  proven inapplicable by an exclusive router decision. A valid graph with router
  yes -> a and no -> b executes only a for true input, then fails for missing b
  input. No actual work or external input remains on the chosen path.
- Evidence: new independent probe first checks `validateSwarmDesign` has no error
  diagnostics, then verifies only a executed. Expected completed; actual failed.
- Expected: distinguish a branch skipped by an evaluated route from a node awaiting
  required external data. Do not revert to ignoring all never-activated nodes.
- Correction: persist explicit branch applicability/skipping evidence or implement
  equivalent conservative terminal reasoning. Inapplicability must propagate through
  downstream branch nodes without hiding joins or genuine incomplete inputs.
- Verification: retain all three probes; test both route choices, unselected
  multi-node paths, reconvergence and missing external input independently.

## Executed evidence

Initial `vitest run packages/engine/tests/review-009-probes.test.ts`: **2 failed**,
confirming R1 and R2 (2026-12-04).

Follow-up after remediation: original **2/2 passed**. Inspection confirms operator
reconciliation resolves the durable queue record atomically, recovery skips terminal
runs/resolved turns, and missing initial input records now produce diagnostics.

Expanded first follow-up: **2 passed, 1 failed**. The new exclusive-router probe
validated without design errors and reproduced R3 before correction.

Final independent rerun (2026-12-04):

- `vitest run packages/engine/tests/review-009-probes.test.ts`: **3/3 passed**.
- `vitest run packages/engine/tests/execution-engine.test.ts packages/engine/tests/review-009-probes.test.ts`:
  **30 tests passed, 2 files**, 3.67 seconds.

Final source inspection confirms inactive-branch inference excludes public-input
obligations, manual agents, pending arrivals/triggers, approvals and waiting nodes.
Candidates must have activating incoming sources; eliminating candidates whose
sources remain open and requiring reachability from a completed closed source
prevents arbitrary disconnected cycles being treated as success. Proven inactive
nodes receive persisted skipped flags and journal events in the completion
transaction. The original missing-external-input probe still passes. Additional
owner tests cover manual branch obligations and a dormant feedback component with
closed external-source evidence; these were included in the independently executed
30-test run. No Major or Minor findings remain open in the reviewed engine scope.

This verdict covers the inspected orchestration engine and its reported
remediations. It does not independently certify database implementation, server/UI
integration, browser coverage, full repository checks or live provider execution.
The supplied deterministic runtime remains explicitly test/demo functionality.

No engine implementation corrections were made by this reviewer. Separately,
lead-authorized queue FIFO and trusted queue reconciliation support were implemented
by this reviewer: durability tests **10/10 passed**, database TypeScript and scoped
ESLint passed. This database remediation is not an independent review of that code.
Full integration, CI, and browser verification remain lead-owned and are not implied
by this report.
