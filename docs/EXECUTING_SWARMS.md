# Executing swarms

SWARM-009 introduces durable execution with a **simulated deterministic demo**
runtime. It does not call an AI provider or perform external tool operations.
OpenAI and Codex adapters are separate later milestones.

## First run

1. Create an agent in Agent Builder. Select **Deterministic test/demo (simulated)**
   in Runtime. Remove any model, credential, or workspace configuration carried
   from another runtime. Select stateless memory for this initial executor.
2. Add an output port with stable ID `answer` and string schema. In the advanced
   runtime configuration editor, enter `{"outputs":{"answer":"Demo result"}}`.
   Set lifecycle completion to turn complete and publish the agent.
3. Add that published agent to a swarm. Configure the exposed output to reference
   its `answer` port and choose outputs-ready completion in Swarm policy.
   Supply required inputs through exposed bindings or valid defaults. Validate
   and publish the swarm.
4. Open its published Studio version and choose **Open run launcher**. The exact
   swarm and version IDs are filled in. Input JSON maps exposed input port IDs
   to values; use `{}` when there are no required external inputs.
5. Start the run. The execution page polls actual persisted state. Select a saved
   run to inspect status, outputs, turns, and events after reload.

Pause prevents new jobs from starting and waits for in-flight turns to settle.
Resume queues a paused run. Cancel revokes active job leases, so late results
cannot publish outputs. The page also exposes pending Human Approval controls
with the exact proposed operation and approve/reject decisions.

The basic page shows the first 50 runs and first 200 turns/events/approvals.
Full visualization and SSE reconnect behavior are planned for SWARM-017.

## Demo configuration

`outputs` is an object keyed by output port ID. Optional `messages` is an array
of `{recipientNodeId,type,payload}`; explicit enabled communication channels must
authorize each message. No arbitrary sender identity is accepted from the runtime.
SWARM-010 adds exact operation-bound approval continuations for communication.
Unresolved policy approvals fail closed. See the
[collaboration guide](AGENT_COLLABORATION.md) for structured actions and review loops.

`delayMs` simulates up to 1,000 ms of work. `failuresBeforeSuccess` simulates up
to 10 failed attempts; retry settings must allow enough attempts.
`failureOutcome` is `known` or `uncertain`; uncertainty interrupts the run rather
than granting automatic replay. `completion` is `completed` or
`waiting_for_input`. `steps` selects configured values by session turn index;
the last step repeats, subject to execution limits. These are fixtures, not AI
reasoning or generated research results.

All output values must satisfy the declared port schemas. Failed validation
rolls back output routing and scheduling. Tools, workspace/credential access,
and token/monetary budget accounting are unavailable for this demo executor.

## Recovery and limits

SQLite stores immutable full graph snapshots and scheduling checkpoints. Startup
and periodic recovery detect expired leases. Safely replayable work can retry
within its configured attempt cap; uncertain work requires an established outcome
and explicit operator reconciliation. A one-attempt job cannot gain another
attempt merely because the application restarted.

Run duration measures wall time from creation, including pauses, input/approval
waits, and application downtime. Activation and turn caps stop feedback loops
with explicit failure. Completion requires actual terminal evidence and no
remaining required work. An empty queue by itself does not mean success.

Global concurrency and lease duration are configured through
`SWARM_EXECUTION_CONCURRENCY` and `SWARM_EXECUTION_LEASE_MS`. Per-run limits are
pinned in the published swarm. One agent session executes one turn at a time.

## REST operations

- `POST /api/runs`: `{swarmId,versionId,inputs}`; stored published pins only.
- `GET /api/runs?limit=50&cursor=...`: paginated history.
- `GET /api/runs/:id`: bounded execution snapshot and immutable graph snapshot.
- `GET /api/runs/:id/events?afterSequence=0&limit=200`: durable event pages.
- `POST /api/runs/:id/pause`, `/resume`, `/cancel`: lifecycle controls.
- `POST /api/runs/:id/inputs`: `{correlationId,idempotencyKey,inputs}`.
- `POST /api/runs/:id/activate`: `{nodeId,correlationId,idempotencyKey}`.
- `POST /api/runs/:id/approvals`: `{approvalId,fingerprint,decision}`.
- `POST /api/runs/:id/reconcile`: `{turnId,outcome,outputs?}` for an interrupted
  turn whose real outcome has been established. This never invokes the executor.

Use a fresh idempotency key for each distinct input or activation operation.
Reusing a key with changed content is rejected. Reconciliation and approvals are
local-user decisions subject to the existing host/origin checks; the single-user
application is not a network-accessible multi-tenant API.
