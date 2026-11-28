# SWARM-014 — Tool Registry, Native Tools and MCP Integration

## Objective

Implement a modular tool system that allows any agent to be granted compatible capabilities.

## ToolDefinition

Define:

- Unique tool identifier.
- Name and description.
- Version.
- Input JSON Schema.
- Output JSON Schema.
- Capability category.
- Side-effect classification.
- Required permissions.
- Credential requirements.
- Approval policy.
- Timeout and execution limits.
- Runtime compatibility.

## Tool execution service

Implement a central tool invocation path responsible for:

1. Validating tool input.
2. Authenticating the requesting agent identity.
3. Checking runtime compatibility.
4. Enforcing grants and resource restrictions.
5. Checking approval requirements.
6. Applying timeout and cancellation policies.
7. Executing the tool.
8. Validating output.
9. Recording results and execution events.

## Native V1 tools

Implement practical capabilities for:

- Reading authorized workspace files.
- Listing authorized workspace directories.
- Writing authorized artifacts.
- Reading Git status and diffs.
- Querying permitted HTTP endpoints.
- Creating structured email draft artifacts.
- Retrieving permitted run-scoped artifacts.

Use the OpenAI runtime's built-in web search capability where configured.

## MCP integration

Implement MCP server registration and connection management using supported official SDK interfaces.

Support configured local stdio servers and supported remote transports.

Provide:

- Explicit user registration and trust approval.
- Tool discovery.
- Input/output schema mapping.
- Connection status.
- Per-agent tool grants.
- Credential references.
- Invocation audit records.

Never automatically install or execute arbitrary server packages discovered in model output.

## External email

Provide an MCP or native connector contract for email read, draft and send operations.

At minimum, V1 must support creating actual email draft artifacts without requiring an external account.

Provide a documented compatible connector setup for live external email operations.

Require explicit authorization before sending email or performing other externally visible side effects.

## Credential management

Use an OS credential store or an appropriately protected secret-storage mechanism.

Never expose secret values through frontend APIs, model context, exports or logs.

## Security

Enforce workspace boundaries, path canonicalization, symlink handling, HTTP destination restrictions and tool-specific resource permissions.

Protect HTTP tools against SSRF, redirects to forbidden destinations and excessive response sizes.

Do not confuse tool discovery with tool authorization.

## Acceptance criteria

- New tools can be registered without modifying agent definitions or the engine.
- Agents see only granted compatible tools.
- Authorized file and artifact operations work.
- Unauthorized workspace access is denied.
- An approved MCP test server can be connected and invoked.
- Tool invocations are persisted and observable.
- External write or send actions require configured approval.
- Secrets are absent from exports and logs.

Add adversarial authorization and boundary tests.
