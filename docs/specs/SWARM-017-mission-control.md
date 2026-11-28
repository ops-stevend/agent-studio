# SWARM-017 — Mission Control and Live Execution Monitoring

## Objective

Implement a real-time operational dashboard for active and historical swarm executions.

## Run management

Provide:

- Start run with validated input.
- View active runs.
- View completed and failed runs.
- Pause and resume.
- Cancel.
- Retry eligible failed tasks.
- Inspect historical runs.
- Resume interrupted executions where supported.

## Live graph

Display the immutable swarm graph associated with the selected run.

Overlay current node execution state:

- Idle.
- Queued.
- Running.
- Waiting.
- Awaiting approval.
- Completed.
- Failed.
- Cancelled.

Show active message and data delivery events without compromising graph usability.

## Agent inspector

For each active agent, show:

- Runtime and model.
- Session identifier.
- Current task.
- Turn history.
- Incoming and outgoing messages.
- Tool invocations.
- Input and output values.
- Produced artifacts.
- Errors.
- Usage information.

Do not claim access to private model reasoning or hidden chain-of-thought. Display available provider events, summaries, tool activity and observable execution evidence.

## Task board

Provide task management views for queued, assigned, in-progress, awaiting review, revision requested, blocked, completed and failed tasks.

Show parent-child task relationships.

## Event console

Implement an ordered, searchable, filterable execution timeline containing:

- Run lifecycle events.
- Agent turn events.
- Messages.
- Tool invocations.
- Approval requests.
- Validation failures.
- Artifacts.
- Errors.

## Human interaction

Allow the user to send authorized messages to agents, provide requested input and respond to approvals.

Record human interventions in the execution audit history.

## Real-time updates

Use Server-Sent Events with durable event sequence IDs.

Implement reconnect and catch-up behavior using persisted events.

Avoid duplicate events after reconnect.

Provide REST snapshots for initial state and recovery.

## Metrics

Show actual recorded:

- Active agent count.
- Task progress.
- Message count.
- Tool call count.
- Execution duration.
- Token usage.
- Known and estimated cost.

## Acceptance criteria

- An executing swarm can be monitored without refreshing the page.
- Agent status corresponds to persisted execution state.
- Messages and artifacts are inspectable.
- User interventions reach the correct agent.
- Approvals can be resolved from Mission Control.
- Disconnecting and reconnecting restores consistent state.
- Historical runs display the exact graph version originally executed.
- Unsupported runtime operations are clearly indicated.

Add browser end-to-end tests with a deterministic multi-agent run.
