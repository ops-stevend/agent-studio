# Runtime adapter development

SWARM-011 provides the execution boundary used by future provider integrations.
The shipped deterministic adapter remains explicitly simulated. There are no
OpenAI/Codex SDK calls in this milestone.

## Implement and register an adapter

Implement the domain `RuntimeAdapter` interface. Declare stable ID/version,
configuration JSON Schema, capability flags, safe diagnostic codes and lifecycle
methods. Required methods validate configuration, check availability/authentication,
create/dispose sessions and execute a turn. Optional methods provide resumption,
streaming, native cancellation and usage; each must agree exactly with its flag.
An optional reasoning schema drives the corresponding configuration editor.

Register complete instances with `RuntimeRegistry` from the backend `/registry`
entry point. Duplicate IDs, invalid schemas, identity disagreement and missing or
unadvertised methods are rejected. Registration pins metadata and method references;
replace an adapter with a new correctly versioned instance rather than mutating it.
Mutable provider clients/session state remain private implementation details.

The server accepts registered adapter instances through its host configuration.
Its executable catalog comes from those instances. Extra configuration profiles
cannot claim an executor or replace real adapter declarations. Availability/auth
checks are bounded, read-only prerequisites; they must not create sessions or run
work. Missing credentials produce safe actionable diagnostics, never raw headers
or credential values.

## Package boundaries

- `@swarm-studio/domain`: contracts and validation, no SDK or runtime execution.
- `@swarm-studio/runtimes/metadata`: browser-safe descriptors and configuration.
- `@swarm-studio/runtimes/registry`: backend registration and ownership checks.
- `@swarm-studio/runtimes/adapters`: executable adapters and default registry.
- `packages/engine`: durable host lifecycle, sessions, streams and final effects.

The runtime package root retains metadata-only compatibility. Never import a
provider SDK through a frontend/shared metadata entry point. Engine demo/error
exports are temporary compatibility aliases; implementations now live outside it.

## Invocation and result

Invocation includes immutable agent instructions/configuration, run/session/turn/
correlation identities, validated typed inputs, authorized messages/inbox, current
durable task, limits, allowed tools, communication destinations, workspace context,
managed adapter session and cancellation signal. Capability descriptions do not
grant privileges. Workspace context is currently null and tool-bearing executions
remain gated until their integration milestones.

Return declared output-port values, structured action proposals, legacy messages
where needed, completion state and optional summary/artifact references/usage/
diagnostics. A returned provider-session ID must match the lifecycle binding;
model output cannot select a different conversation. Artifact references must
resolve to authorized records. Strict local validation remains authoritative even
when the provider claims structured JSON support.

Streaming adapters yield user-visible text deltas, diagnostics, usage observations
and one terminal result. The host bounds event count/size and persists observations
under the active lease. Streamed content never executes actions. Do not expose
hidden reasoning or credentials as diagnostic/text events. Independently valid
terminal usage survives rejection of malformed actions; it cannot authorize them.

## Sessions and failures

Stateless memory creates/disposes a context per turn. Session memory requires the
resumption capability. The host pins adapter version and persists exact provider
ownership before executing work; later turns and restarts resume that mapping.
Expired, unavailable, closed or differently versioned persistent sessions fail
explicitly. Arbitrary external UI sessions cannot be imported through this contract.

Provider IDs are opaque strings, not paths or URLs. Immutable ownership history
prevents reuse across managed agents/runs. Legacy IDs without a known adapter
version remain visible but are not silently resumed. On an interrupted create call,
an external context may exist without a durable binding. Preserve uncertainty and
require reconciliation rather than repeating an unknown side effect.

Use `RuntimeExecutionError` with safe code/category, retryability and independent
known/uncertain outcome. Categories cover authentication, provider, timeout, rate
limit, malformed output, context limit, cancellation, unsupported capability and
invalid session. Retryability never overrides uncertainty or configured attempt
caps. Host deadlines report timeout separately from user cancellation.

Disposal failure produces a diagnostic and retains honest status. Native cancel
support does not imply a remote provider can always stop; lease revocation still
prevents late local effects. The engine never promises exactly-once external work.

## Usage and verification

Token/cost metrics explicitly distinguish actual, estimated and unavailable.
Unknown values are null rather than invented zero. Reporting alone cannot enforce
a hard spend cap, so current strict unsupported budgets remain rejected.

Run the shared lifecycle suite against each adapter with controlled SDK fixtures,
then opt-in live tests for real providers. Exercise stateless isolation, persistent
reopen, scope/version violations, configuration/auth failures, expiry, abort during
creation, stale bindings/streams/results, malformed structured output and usage
retention. Keep deterministic, mocked and live evidence distinct. Never treat a
mock or a configured metadata profile as verified provider execution.
