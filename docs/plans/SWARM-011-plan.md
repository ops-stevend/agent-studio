# SWARM-011 implementation plan

Start from SWARM-010 merge `e56580f63715821865dac774e3a946b8c5f4bf6a`
on `feat/swarm-011-runtime-framework`. The saved specification is authoritative.

## Ownership

- Domain delegate: full provider-independent adapter/session/event/result/usage/
  error contracts, execution-record extensions and domain tests.
- Runtime delegate: registry, metadata/capability agreement, lifecycle runner,
  deterministic demo adapter and shared contract tests in packages/runtimes.
- Database delegate: migration0003, provider-session ownership/version bindings,
  non-completing fenced lease effects and persistence tests.
- Lead: engine lifecycle integration, fixture compatibility/migration, server
  registry/catalog/readiness, browser capability notices, documentation, full
  verification, independent review and GitHub delivery.

Publish exact interfaces early. No agent edits another owner's files silently.
Root alone builds packages and runs browser checks.

## Contract and boundaries

Adapters declare identity/version, configuration schema and capabilities plus
validation, availability/authentication, session create/resume/dispose, execution,
streaming, cancellation, structured outputs, tool mechanisms and usage support.
Optional capabilities require corresponding methods; registration rejects
metadata/method mismatches. Unsupported operations are surfaced explicitly.

Retain all collaboration invocation context and add authoritative allowed tools,
communication destinations, limits, workspace context and managed session reference.
Normalize final outputs/actions/artifacts/summary/usage/provider-session diagnostics
and terminal state. Extend strict engine result validation deliberately; informational
streams never authorize actions or route partial outputs.

Domain owns contracts, runtimes owns implementations/registry, engine owns durable
execution and authorization. Move the demo executor into runtimes and preserve
temporary engine re-exports. Move shared typed runtime failures out of engine to
avoid cycles. No SDKs are added in this milestone.

Split browser-safe metadata exports from backend registry/adapters so later SDKs
cannot enter frontend bundles. Public catalog entries come from actual registered
adapters, retaining the unavailable custom configuration profile. Form schema and
capability metadata must match the executable adapter.

## Session semantics

Stateless turns create isolated ephemeral contexts and dispose them. Persistent
run-scoped agents require declared resumption support. Bind provider IDs and adapter
versions to exact managed run/session ownership; never import an arbitrary external
thread or silently share it across agents/runs. Preserve identifiers on expiry and
surface invalid sessions instead of silently resetting conversational state.

Provider lifecycle calls run outside SQLite transactions. A narrow non-completing
lease effect transaction fences durable bindings/events before actual turn work.
Timeout/abort applies to the whole async lifecycle, including session creation and
resumption. Late/stale workers cannot bind a session, stream events or publish
results. Interrupted creation may leave an orphan provider context; uncertain
outcomes require reconciliation, not an exactly-once claim.

Classify authentication, provider, timeout, rate limit, malformed output, context
limit, cancellation, unsupported capability and invalid session failures. Retryable
classification never overrides uncertain outcome protection. Keep current strict
token/cost-budget rejection until accounting/enforcement is supported; unknown
usage remains unavailable rather than invented zero.

## Compatibility and verification

Existing deterministic fixtures using the minimal executor should migrate through
an explicit test adapter helper rather than silently gaining production capability.
Preserve SWARM-009/010 regressions and temporary public import shims where useful.

Run one shared lifecycle suite against demo and controlled persistent fixtures.
Test registration/config/auth failures, capability agreement, stateless isolation,
resume after SQLite reopen, cross-run/agent provider-ID rejection, expiry, aborted
creation/stale leases/late streams, malformed outputs/actions/ports, retained
usage/diagnostics and session mapping, and cancellation semantics. Streaming must
not commit orchestration effects before final authoritative validation.

Run complete lint/types/unit/build/browser gates and independent review. Save exact
evidence and remaining limits before verified CI/merge/branch cleanup. Provider
SDK and credential-backed verification belong to SWARM-012/013.
