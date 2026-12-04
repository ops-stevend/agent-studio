# SWARM-009 implementation plan

The saved specification remains authoritative. Start from SWARM-008 merge
`d0f2057d8edcb429a0bcb5b36009033b134f279a` on `feat/swarm-009-engine`.

1. Extend SQLite with fenced leases, persisted fair dispatch ordering, immutable
   execution snapshots, revisioned checkpoints, and logical delivery deduplication.
   Preserve the existing checksummed migration; add migration 0001.
2. Implement a deterministic durable engine with correlation-partitioned input
   queues, bounded activations, transactional result routing, actual completion
   evidence, control handlers, and an explicitly simulated demo executor.
3. Integrate authoritative run-start validation and executor checks in Fastify.
   Add persisted run snapshots and operational endpoints, plus a small usable
   execution interface. Full Mission Control remains SWARM-017.
4. Verify concurrency, retry, cancellation, pause, restart, joins, feedback,
   deduplication, and stalls. Independently review before marking accepted.
5. Update semantics, security, status, and completion evidence; push checkpoints,
   require passing CI, merge, synchronize main, and remove the merged branch.

## Ownership and contracts

- Database delegate: database queue/schema/migration/execution-store and tests.
- Engine delegate: engine orchestration and tests, minimal domain runtime contract.
- Lead: server/shared API, runtime metadata, UI, integration, documentation, GitHub.
- Delegate a separate deterministic runtime/control implementation after agreeing
  its interface with the engine owner. Never edit another owner's files silently.

Database commits are synchronous transactions; no transaction spans an awaited
runtime call. Lease owner plus generation and unexpired deadline fence all results.
Cancellation revokes leases. Recovery distinguishes safely replayable pure/demo
work from uncertain external effects, which require reconciliation.

Inputs use stable port IDs and remain partitioned by node and correlation. A
manual or message trigger never supplies missing required typed data. Defaults
seed once; new feedback arrivals permit later bounded activations. Completion
requires terminal evidence and no unresolved required work, not merely an empty
queue. Define exact control, timeout, and duration semantics in the implementation
ADR and tests. The demo runtime must always be labeled simulated.

No OpenAI/Codex SDK integration or live-provider success is claimed in this phase.
