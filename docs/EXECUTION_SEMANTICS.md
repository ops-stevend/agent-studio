# Execution semantics

Status: requirements only; the execution engine is not implemented.

Use durable event-driven orchestration supporting branching, concurrent agents,
correlated inputs, persistent conversations, and bounded review cycles. Do not
restrict the graph to a DAG. Data delivery and conversation authorization are
separate mechanisms.

Runs pin immutable published configurations. Validate graphs and inputs before
enqueueing work, and validate runtime results and actions before routing them.
Serialize turns within an agent session by default while permitting independent
agents to run concurrently. Persist messages and scheduling decisions transactionally.

The single-host queue needs leases, heartbeats, stale lease detection, idempotency,
bounded retries, fair scheduling, cancellation, and global/per-run concurrency limits.
Input bundles must preserve correlation. Completion requires declared terminal
conditions and no remaining required queued or active work. Waiting or stalled work
must not be reported as success.

Persist legal lifecycle transitions. Pause, resume, cancellation, waiting,
interruption, and failure require explicit semantics. Recover internal state after
restart; uncertain external operations require reconciliation rather than blind
repetition. Do not promise exactly-once external side effects.

Detailed state machines and transactional boundaries will be specified and tested
in SWARM-002, SWARM-003, and SWARM-009–011 before implementation claims.
