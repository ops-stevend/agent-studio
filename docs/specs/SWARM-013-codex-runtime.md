# SWARM-013 — Codex Runtime Adapter

## Objective

Integrate the official Codex SDK as a production Swarm runtime.

Consult current official Codex SDK documentation before implementing this adapter.

Use supported programmatic interfaces rather than relying on brittle terminal scraping or undocumented session files.

## Runtime functionality

Implement:

- Codex availability checks.
- Authentication and prerequisite diagnostics.
- Thread creation.
- Thread resumption using supported identifiers.
- Turn execution.
- Streaming events where supported.
- Structured final output.
- Error normalization.
- Cancellation where supported.
- Persistent provider thread identifiers.

## Workspace management

Allow users to associate Codex agents with explicitly registered local workspaces.

Configure:

- Working directory.
- Repository identity.
- Filesystem access policy.
- Read-only or write-capable execution.
- Network access policy.
- Sandbox and approval configuration.
- Branch or Git worktree association.

Enforce security boundaries using supported runtime and operating-system mechanisms.

Do not treat instructions such as "do not edit files" as an adequate substitute for enforced read-only access.

If a requested isolation policy cannot be enforced, reject that execution configuration.

## Git isolation

Support optional per-agent or per-task Git worktree creation.

Implement safe worktree lifecycle management.

Do not delete dirty worktrees or automatically overwrite uncommitted user changes.

Do not automatically push commits, merge branches or modify protected branches.

## Codex collaboration

Provide Codex with structured task context including:

- Requirements.
- Acceptance criteria.
- Prior review findings.
- Relevant messages.
- Authorized workspace information.
- Expected output contract.

Support the generic Swarm action result contract.

Where direct orchestration tools are unsupported, use validated structured turn results to request messages or task transitions.

## Result capture

Capture:

- Completion summary.
- Changed-file metadata.
- Git diff artifact where applicable.
- Test results where available.
- Structured output.
- Provider thread identifier.
- Runtime diagnostics.

Treat agent-reported test success as a claim unless independently verified through recorded tool execution or deterministic verification.

## Acceptance criteria

- A Swarm agent can invoke a real Codex execution using configured credentials.
- A Codex agent can work in an authorized temporary repository.
- A later task can resume the same managed Codex thread.
- Reviewer feedback reaches the implementation session.
- Read-only reviewers cannot modify protected workspace contents.
- Independent write-capable agents can use isolated worktrees.
- Provider errors are surfaced accurately.
- Existing user repositories remain protected.
- Mock contract tests and opt-in live integration tests are provided.

Document which Codex capabilities are supported by the installed SDK and which remain unavailable.

Do not assume arbitrary external Codex UI sessions can be imported or controlled unless an official supported interface exists.
