# Runtime adapters

`@swarm-studio/runtimes/metadata` (also the root export) contains browser-safe
configuration schemas and catalog descriptors. Import executable adapters through
`@swarm-studio/runtimes/adapters` and the registry through
`@swarm-studio/runtimes/registry`. Provider SDK imports belong only behind those
backend entry points.

The deterministic demo is explicitly simulated. It produces configured inert JSON
and has no provider, tools, workspace, network or persistent session state.
SWARM-012/013 implement actual SDK-backed adapters; no provider SDK ships here yet.

An additional adapter implements the domain `RuntimeAdapter` contract and supplies
stable identity/version, configuration schema, capability flags, configuration
validation, availability/authentication checks, session creation/disposal and turn
execution. Optional resumption, streaming, cancellation and usage methods must
match their capability flags exactly. Register it with `RuntimeRegistry`; duplicate
IDs and inconsistent declarations are rejected. Discovery does not authorize work.

Configuration validation returns static diagnostics and never configuration values.
Availability and authentication are separate asynchronous checks. A false capability
is a deliberate unsupported operation: a provider must not silently start a new
conversation when resumption is requested or replace an expired provider session.
Session ownership includes runtime ID/version, run ID and managed agent session ID.
The execution engine owns durable provider bindings, leases, abort/timeout scopes,
permissions, final-result validation and effects. Streamed events are informational;
only a final result validated by the engine can route outputs or commit actions.
