# ADR0007: Typed data flow and pure correlated operators

Status: implemented for SWARM-007; verification and independent acceptance remain
tracked in `IMPLEMENTATION_STATUS.md` and the milestone review report.

## Context

The visual designer needs persistent typed data connections, deterministic control
configuration, and representable feedback cycles. The execution scheduler and
provider adapters are later milestones. Editing a connection must not imply that
an engine has delivered data or that data delivery permits conversation.

Arbitrary JSON Schema subsumption is outside the supported static analysis. JSON
selection and transformation must remain declarative, preserve exact payloads, and
avoid code evaluation or prototype traversal. A join must never combine unrelated
run, node, or correlation groups.

## Decision

Keep connection configuration in the provider-independent domain definition.
Persist `validationMode: static | dynamic`, with static as the default. Domain
analysis reports compatible, incompatible, or unknown for supported schema and
mapping shapes. Reject known incompatibility. Unknown identity compatibility needs
an explicit dynamic-validation choice; explicit mappings retain warnings when their
result cannot be proven compatible. Always validate actual source and mapped target
payloads during runtime projection, regardless of the static result.

Implement bounded, side-effect-free operators in `packages/engine`: own-property
RFC6901 selection, strict comparisons and structural equality, immutable identity/
select/object mapping, ordered router selection, connection projection, and a join
reducer. Routers choose the first matching declared route, then an explicit fallback;
absence of both means no selected output. Validate router input and selected output
contracts. Missing mapping selections fail explicitly. Return structured,
value-free diagnostics rather than echoing submitted payloads.

Bound plain JSON before recursive processing and bound mapping expansion before
cloning repeated selections. Preserve own prototype-named JSON data safely.
Payload validation uses the actual value and own properties, without coercion,
inserted defaults, or stripping keys. Reject the unsupported named `__proto__`
schema-map case explicitly rather than silently changing the contract.

Represent joins as bounded serializable state keyed by run, node, and correlation
IDs, with injected monotonic time. Validate each delivery against its input contract.
Keep payload arrays distinct from delivery bundles. Reject duplicate cardinality-one
arrivals; accumulate cardinality-many arrivals within byte/value bounds. Emit after
at least one accepted delivery when all required inputs are present. Omit absent
optional ports, retain schema-valid null values, and never insert defaults. Timeout
effects explicitly report failure or partial emission and missing required inputs.
Reject further arrivals after emission or timeout. Fresh state and effect values
prevent mutation from changing an earlier result.

Treat FIFO/latest selection, correlation-ID generation, activation, required
delivery, durable deduplication, timeout jobs, and transactional emission as
SWARM-009 scheduler responsibilities. Current operators return projections and
effects; they do not invoke providers, enqueue work, or establish external outcomes.
Human Approval configuration confers no approval authority.

Analyze enabled data connections for strongly connected feedback components without
imposing a DAG. Preserve finite positive activation/duration policy bounds and check
the selected End/output completion structure. A bounded or structurally reachable
cycle is not proof of successful termination. Future execution must report bound
exhaustion and stalled required work explicitly instead of treating them as success.

## Alternatives and consequences

Claiming general schema compatibility would allow unsupported constraints to be
silently ignored. Rejecting every unknown schema would prevent legitimate custom
contracts. A persisted dynamic-validation choice plus visible diagnostics preserves
both conservative checking and deliberate authoring.

Evaluating scripts or expressions would expand the trust boundary. Mutable join
closures would hide correlation state and complicate reload/replay. Generating IDs
or reading wall-clock time inside operators would make deterministic tests and
durable replay harder. Pure functions and explicit state keep these decisions
reviewable and reusable by the later engine.

Static checks and pure tests supply data-flow evidence, not operational execution
evidence. Conditional reachability cannot prove liveness, and synchronous schema
regular expressions still lack hard CPU isolation. Full communication policy,
run-readiness validation, durable orchestration, and approval execution remain
separate milestones. No database migration is needed for the added connection
metadata stored inside immutable definition JSON.
