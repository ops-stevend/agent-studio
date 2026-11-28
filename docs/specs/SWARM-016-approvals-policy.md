# SWARM-016 — Human Approval and Execution Policy Engine

## Objective

Implement centralized execution safeguards and human-in-the-loop approval mechanisms.

## Approval requests

Support approval requests originating from:

- Human Approval control nodes.
- Agent escalation.
- Tool invocations.
- Sensitive communication channels.
- Workspace changes.
- External side effects.
- Execution budget extensions.

Each request must contain:

- Requesting agent.
- Associated run and task.
- Operation being proposed.
- Relevant parameters.
- Risk or reason description.
- Relevant artifacts.
- Creation time.
- Expiration policy.
- Decision status.

## Approval decisions

Support:

- Approve.
- Reject.
- Request revision.
- Cancel associated task.
- Cancel run.

Support one-time approval.

Reusable approval policies must be explicitly configured by the user and restricted to narrowly defined operations.

Bind approvals to the exact operation and parameters reviewed. Changing approved parameters invalidates the approval.

Prevent approval replay.

## Runtime behavior

Only the dependent work should pause when possible.

Unrelated eligible tasks may continue.

After approval, resume the dependent execution safely.

Rejected requests must follow the configured error or revision path.

## Execution limits

Implement configurable limits at applicable agent, task and swarm scopes:

- Maximum turns.
- Maximum messages.
- Maximum task revisions.
- Maximum tool calls.
- Maximum execution duration.
- Maximum concurrent agents.
- Maximum token consumption.
- Maximum known monetary cost.

Clearly distinguish actual cost, estimated cost and unavailable usage information.

Where a strict monetary budget is required but reliable accounting is unavailable, reject unsupported configurations or require an explicit fallback policy.

Check limits before scheduling additional work and after usage is reported.

Do not promise exact hard cost caps where providers cannot enforce them.

## Security controls

- Default-deny messaging and tool access.
- Workspace isolation.
- Secret redaction.
- Approval enforcement outside model instructions.
- Untrusted content handling.
- Local API protection and origin checks.
- Audit logging.
- Safe cancellation.

Provider-native operations that cannot be intercepted must use enforceable runtime sandbox policies or be disabled.

## UI

Create a global approval inbox and approval detail view.

Show waiting agents and affected tasks.

## Acceptance criteria

- Sensitive operations cannot execute before required approval.
- Approval rejection prevents execution.
- Approvals cannot be replayed for a different operation.
- Unrelated agents can continue while a dependent task waits.
- Turn, message and revision limits stop unbounded loops.
- Run cancellation propagates to supported active runtimes.
- Budget exhaustion produces explicit diagnostic state.
- Model-generated requests cannot elevate permissions.

Add comprehensive policy enforcement tests.
