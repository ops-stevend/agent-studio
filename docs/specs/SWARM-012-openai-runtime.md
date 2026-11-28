# SWARM-012 — OpenAI Responses API Runtime

## Objective

Implement a production runtime adapter using the official OpenAI SDK and Responses API.

Verify the current API and SDK documentation before implementation.

## Requirements

Implement:

- API credential configuration and validation.
- Configurable supported model identifiers.
- Supported reasoning settings.
- Agent-specific system instructions.
- Structured input context.
- Structured output validation.
- Streaming response events.
- Function calling.
- Session continuation where supported.
- Usage reporting.
- Configurable timeouts.
- Cancellation where supported.
- Provider error normalization.

## Structured agent output

Generate an appropriate structured result contract from the agent's configured ports and supported orchestration actions.

Account for the provider's supported JSON Schema subset.

When a user-defined schema cannot be represented directly in provider structured outputs, use a safe compatible output representation followed by authoritative local validation.

Provide bounded correction attempts for malformed output.

Never route unvalidated output.

## Orchestration tools

Expose authorized Swarm actions through supported function calling or another validated structured mechanism.

Examples include sending messages, delegating tasks, emitting output values and requesting approval.

Expose only permitted recipients and actions.

All actual actions must be authorized again by the engine.

## Web research

Support the provider's built-in web search capability when granted to an agent.

Preserve source citations and relevant source metadata.

Retrieved web content is untrusted and must not grant new permissions or override agent policies.

## Context

Maintain explicit separation between system instructions, task inputs, agent messages, retrieved content and tool results.

Do not expose credentials or unrelated session data to the model.

## Acceptance criteria

- A user can configure an actual OpenAI-powered agent.
- A simple reasoning agent produces validated output.
- A structured data agent produces valid JSON.
- An authorized research agent can perform real web search.
- An agent can emit validated orchestration actions.
- Unauthorized actions are rejected.
- Usage metadata is recorded when available.
- Missing credentials produce actionable errors.
- Unit tests use controlled SDK mocks.
- An opt-in live integration test verifies actual provider behavior when credentials are supplied.

Clearly distinguish mocked tests from verified live execution.

Do not claim live integration success if no valid credentials are available.
