# ADR 0009: Single-host durable execution

Status: accepted for SWARM-009; final checkpoint CI/merge delivery pending.

## Decision

SQLite remains authoritative for jobs, run/session/turn lifecycle, immutable full
published snapshots, revisioned engine checkpoints, and the append-only journal.
No transaction remains open while an executor is awaited. Claiming uses an
immediate transaction and checks global/run/session concurrency. A persisted
dispatch sequence rotates eligible runs even with an injected frozen clock.
Lease owner, generation, and expiry fence heartbeats, commits, and retries.

Execution consumes correlation-partitioned inputs and commits results, downstream
jobs, checkpoints, message policy decisions, and job completion atomically. Port
IDs identify runtime input/output values. Array payloads differ from cardinality
many. Defaults seed initial work; feedback requires fresh arrivals or triggers.
Manual and message activation do not bypass typed required input readiness.

The initial executor is a deterministic **simulated demo**. A minimal independent
contract supplies immutable agent configuration, execution identity, validated
inputs, messages, cancellation, attempt, and turn index. The full runtime adapter
framework follows in SWARM-011. No model SDK or external side effect is present.
Tools and usage-dependent token/monetary budgets are rejected until supported.

Uncertain outcomes interrupt work instead of automatically replaying it. Operator
reconciliation records an established outcome; it is not permission to assume an
external action succeeded. Safe replay remains bounded by configured retry limits.
Pause stops new claims while in-flight work settles. Cancellation aborts active
handlers and revokes leases before accepting later callbacks.

Runs require actual completion evidence and no required pending work. Partial
joins, missing triggers, approvals, retries, and deadlocks cannot manufacture
success. Duration uses elapsed wall time since run creation, including waits and
pauses; this conservative policy also applies across process downtime.

## Initial operational surface

Fastify resolves stored published pins, applies the authoritative catalog-aware
graph validator, and checks available executors before creating a run. REST
snapshots and a basic polling execution page expose real persisted activity.
Full live graph/SSE/task-board Mission Control remains SWARM-017.

Human Approval controls bind decisions to persisted exact operations. General
messaging approval policies and task delegation remain SWARM-010/016; they must
fail closed until implemented. Demo metadata does not confer filesystem, network,
credential, or tool capabilities.

## Verification gate

Record final results in the milestone completion and independent review reports.
This ADR does not itself establish acceptance; unresolved findings remain visible.
