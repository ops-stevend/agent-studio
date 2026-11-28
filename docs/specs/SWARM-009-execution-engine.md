# SWARM-009 — Durable Event-Driven Execution Engine

## Objective

Implement the core orchestration engine capable of executing validated swarm graphs with durable state.

## Run lifecycle

Support:

- Created.
- Queued.
- Running.
- Pausing.
- Paused.
- Waiting for input.
- Waiting for approval.
- Cancelling.
- Cancelled.
- Completed.
- Failed.
- Interrupted.

Define legal state transitions and persist them.

## Execution semantics

A swarm run references immutable published definitions.

When started, the engine must:

1. Validate the graph and initial inputs.
2. Create execution records.
3. Initialize run-scoped agent sessions.
4. Deliver initial input events.
5. Determine eligible node activations.
6. Enqueue durable execution jobs.
7. Execute eligible jobs through the appropriate handler.
8. Validate results.
9. Persist results and outgoing events.
10. Route outputs and messages.
11. Reevaluate readiness and terminal conditions.

## Scheduler

Implement a durable SQLite-backed job queue suitable for a single-host V1 deployment.

Support:

- Configurable global concurrency.
- Configurable per-run concurrency.
- One active turn per agent session by default.
- Job claiming and leases.
- Heartbeats and stale lease detection.
- Idempotency keys.
- Bounded retries with backoff.
- Transactional job creation.
- Cancellation propagation.
- Fair scheduling across runs.

Different independent agents may execute concurrently.

## Input readiness

Define and implement activation semantics for:

- Required input readiness.
- Optional inputs.
- Correlated multi-input joins.
- Message-triggered turns.
- Manual activation.
- Repeated feedback-loop activations.

Do not mix unrelated input bundles.

## Completion

A run may complete only when its declared completion conditions are satisfied and required work is no longer active or queued.

Distinguish completed execution from waiting for input, blocked execution and deadlock.

Implement diagnostics for stalled graphs.

## Recovery

Persist all necessary state to recover after process interruption.

Do not blindly repeat an uncertain external side effect after a crash.

Use explicit interrupted states and reconciliation where execution outcome cannot be established.

## Initial runtime

Implement a deterministic test runtime capable of returning configured outputs, emitting messages and simulating failures.

Clearly label it as a test/demo runtime.

## Acceptance criteria

- A multi-node swarm executes from initial input to final output.
- Parallel independent nodes can run concurrently.
- Conditional and join nodes behave correctly.
- Bounded cyclic graphs execute multiple iterations.
- Run state survives application restart.
- Duplicate job processing does not duplicate logical message delivery.
- Pause, resume and cancellation have defined behavior.
- Infinite loops terminate through configured limits.
- Stalled runs do not falsely report success.

Write extensive engine tests using the deterministic runtime.
