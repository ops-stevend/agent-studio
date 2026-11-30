# ADR0005: Agent Builder, immutable versions, and configuration catalogs

Status: implemented for SWARM-005; final acceptance evidence is tracked in
`IMPLEMENTATION_STATUS.md` and the independent review report.

## Context

The Agent Builder must persist useful, provider-independent definitions before
runtime adapters, protected credential storage, tool invocation, and deterministic
execution exist. Presenting inferred provider capabilities or placeholder executors
would make configuration editing appear to supply unsupported execution behavior.
Published definitions must also retain their identity and history as the editor
adds compatible configuration fields.

## Decision

Implement the Agent Library and tabbed editor against real Fastify/SQLite CRUD and
versioning. Share strict request/resource/catalog contracts through
`@swarm-studio/shared/agent-api`. Validate JSON bounds before recursive parsing,
compile supported JSON Schemas, and check examples/defaults without coercion.
Keep stable port IDs separate from editable names and array order.

Store owner revision tokens alongside returned definitions and require
`expectedRevision` for mutations of existing owners. Return conflicts instead of
overwriting concurrent edits. Publish immutable versions and create fresh drafts
for subsequent edits. Duplicate/import allocate new agent IDs while preserving
configuration and stable port IDs. Version history retains its existing UUID/ID
cursor ordering; it does not promise chronological sorting.

Expose pure configuration descriptors from `packages/runtimes` and `packages/tools`.
The shipped runtime profile is `custom`, with a generic object configuration schema;
the shipped tool catalog is empty. Every descriptor reports
`executionAvailable: false` with an explanation. Editable model/workspace/session
metadata is separate from execution availability. Only a declared reasoning schema
permits profile-specific reasoning configuration. No provider capabilities, model
identifiers, SDK integrations, or executors are guessed.

Allow unknown runtime IDs through advanced configuration. Treat unresolved tool
versions and workspace/credential references as warnings so imported definitions
remain inspectable, editable, and revocable. These warnings do not authorize future
execution; runtime/tool services must resolve references and enforce policy before
invocation.

Reject conventional inline credential-material keys recursively in runtime config,
including domain parsing and export paths. Keep diagnostic messages free of submitted
values. Credential references remain opaque metadata; this guard neither supplies
protected secret storage nor detects credentials under every possible custom key.
Port schema properties named `token` or `password` remain valid data contracts.

Add role descriptions and retry configuration with compatible parsing defaults.
Retry attempts count the initial attempt, default to 1, and are bounded to 10.
Default delays are 1,000/30,000 ms with fixed backoff; maximum delay must be at least
the initial delay. Parsing old versions supplies these defaults in memory without
rewriting stored historical JSON.

## Alternatives

Rejecting all unresolved references would prevent editing portable imported
definitions. Advertising hypothetical provider profiles would require capabilities
that have not been integrated or verified. Rewriting published JSON to add defaults
would violate immutable history. These approaches were rejected.

## Consequences and limits

Users can build, validate, publish, and exchange real agent configuration now.
Configuration validity does not imply execution readiness. Budgets, memory,
activation, retries, tool approval policies, and persistent sessions remain declared
configuration until their corresponding runtime/engine milestones implement them.
There are no live provider tests for this milestone. Exact verification results and
unmet criteria remain recorded separately from this architectural decision.
