# SWARM-010 independent engine review

Verdict: **ACCEPTED** for the reviewed deterministic engine scope (2026-12-04).

## Scope and verification

Read the master specification, SWARM-010, implementation plan, architecture,
implementation status, ADR0009, review prompt, collaboration actions, scheduler,
checkpoints, domain action/lifecycle contracts, relevant queue/repository code and
existing engine tests. This reviewer did not author the implementation and made
no implementation changes. Added independent regression probes only.

Executed with Node24.22.3 and pnpm12.23.0, without rebuilding shared packages:

`pnpm exec vitest run packages/engine/tests/review-010-probes.test.ts packages/engine/tests/collaboration-010.test.ts`

Initial result: existing collaboration suite **26 passed**; independent probes **2 failed**.
Both findings below were reproduced before remediation. After independent source
reinspection and unchanged probe execution, the full engine command
`pnpm exec vitest run packages/engine/tests` passed **95 tests in 7 files**,
including **31 collaboration tests and both independent probes**. No builds were
run by this reviewer.
All evidence is deterministic, using the explicit test executor and SQLite. No
provider execution, external side effect, or live SDK integration was tested.

## E010-01 — Major — Resolved — Task activation loses configured typed input readiness

- Requirement: general-purpose collaboration with typed inputs kept distinct from
  conversational permissions; legitimate task/review activation must still use
  configured, schema-valid input readiness.
- Location: `packages/engine/src/execution-engine.ts:329` (default seeding),
  `:413` (task-filtered inputs), `:431` (required-input check).
- Defect: startup defaults have no task identity. Delegation creates a trigger
  for the new durable task. The scheduler filters out all taskless default inputs
  when considering that trigger. A worker with a required input and a valid
  configured default therefore never executes its first delegated task.
- Proof: independent probe “runs a delegated task when the worker has a required
  typed input with a configured default” sets worker locale input to required
  string/default English and otherwise uses the existing successful revision loop.
  After draining, no worker invocation occurs; assertion expected true, got false.
- Expected: valid configured defaults should permit a legitimate task activation;
  messages must never invent typed values or mix different task data arrivals.
- Correction: define safe per-task default materialization/readiness without
  removing task/correlation isolation; ensure repeat revision activation also has
  a usable documented typed-input strategy.
- Verification: independent probe passes, repeated review loop completes with
  required defaults, two simultaneous tasks remain isolated, missing typed inputs
  still block activation, and existing typed-flow regressions pass.

## E010-02 — Minor — Resolved — Invalid task transitions bypass durable rejection audit

- Requirement: validated actions and rejected-effect observability; denied later
  actions roll back earlier effects while a durable rejection survives.
- Location: `packages/engine/src/collaboration-actions.ts:86`–`:92`,
  `packages/domain/src/lifecycle.ts:105`,
  `packages/engine/src/execution-engine.ts:705`.
- Defect: task update converts only database ValidationError into ActionRejected.
  The domain transition validator throws plain Error. Illegal transitions therefore
  reach generic execution failure and bypass the rejection-audit branch.
- Proof: independent probe issues valid send_message, report_progress, then
  acknowledge_task from the worker. The in_progress → acknowledged transition is
  illegal. Its preceding message and task updates correctly roll back, leaving
  only the original assignment message and assigned task, but listRejected is
  empty (expected one persisted rejection).
- Expected: invalid lifecycle proposals receive a stable rejection code and
  durable audit, with the entire result still rolled back.
- Correction: explicitly validate action lifecycle transitions and normalize the
  rejection, or use a typed transition error handled by this boundary. Do not
  broadly disguise internal failures as validation errors.
- Verification: independent audit probe passes and illegal requester acceptance
  before submission also produces a durable denial without partial effects.

## Remediation verification

E010-01: source now materializes missing configured defaults only when an existing
fresh durable task trigger authorizes that exact node/correlation/task group.
Values pass the existing schema validator and honor instance overrides. Created
inputs have trigger false, so defaults cannot independently activate another
turn. Passive startup defaults for message/manual agents establish readiness
without becoming an outstanding required work obligation. The unchanged
independent loop now completes; owner tests additionally demonstrate repeated
revision using French instance override, two task IDs with isolated bundles,
missing default retaining blocked readiness, invalid-schema override rejection,
and no autonomous post-completion turn.

E010-02: the action boundary now explicitly checks TASK_TRANSITIONS before
repository mutation and throws ActionRejected for illegal state proposals. The
unchanged independent test now records a durable rejection while earlier valid
message and progress changes roll back. An additional owner test covers requester
acceptance before worker submission with the same audit/rollback guarantees.
Infrastructure errors retain their existing classification.

No unresolved findings remain from this engine review. Overall milestone
acceptance remains the lead's responsibility.

## Positive evidence and limits

Existing deterministic tests demonstrate sender/run field rejection, directional
permission enforcement, requester-only acceptance, transaction rollback, exact
revision caps, distinct task activations, frozen-clock inbox order, nonactivating
message retention, retry/restart retention, unresolved-task completion blocking,
exact approval continuations without AI replay, approval cancellation/expiry,
continuation lease recovery, reconciliation processing and task cancellation.
Source confirms permission evaluation happens inside fenced result transactions,
with rejection audit written after rollback, and task IDs resolve from durable
activation rather than a session's most recent task.

These results do not independently establish all possible concurrent interleavings,
full real-process/on-disk restart, provider behavior, browser behavior, or overall
milestone acceptance. Lead-owned complete verification remains necessary.
