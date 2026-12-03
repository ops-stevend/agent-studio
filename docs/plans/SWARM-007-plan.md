# SWARM-007 implementation plan

Extend the persisted graph with typed connection authoring and complete control
configuration. Keep deterministic pure data operators independent of future
scheduling/runtime adapters.

## Ownership

- Domain/metadata: conservative schema/mapped compatibility, feedback-cycle
  analysis, persisted validationMode choice, shared authoritative diagnostics.
- Engine: bounded JSON Pointer/condition/mapping/router/connection/join operators,
  adversarial and correlation-isolation tests. No queue/session execution yet.
- Canvas frontend: typed handle connections, mapped/unknown confirmation,
  connection inspector, labels, feedback rendering and integration.
- Lead: generic declarative/control/port/policy editors, packages, E2E, docs/review
  and verified GitHub delivery.

## Decisions

Known incompatibility is rejected. Unknown identity compatibility needs an explicit
persisted dynamic-validation choice; explicit mappings still show unresolved
compatibility warnings. Runtime payloads always require source/target validation.
Do not claim arbitrary JSON Schema subsumption.

JSON Pointers select own properties; no code evaluation, coercion or prototype
traversal. Mapping is identity/select/object declarations. Routers select the first
matching route, otherwise explicit fallback. Joins separate run/node/correlation,
retain payload-array versus cardinality distinctions, inject time, and bound data.
The durable scheduler in009 will persist/reconcile these effects.

Analyze enabled data edges for cycles, including self-loops. Existing positive
finite activation/duration defaults are bounds; omitted fields are not unbounded.
Check configured End/output completion references and retain honest warnings where
structural reachability cannot prove a condition eventually succeeds. Caps stop
work with explicit exhaustion rather than pretending success in future009.

Control definitions remain distinct from agents. Configure all seven kinds with
stable ports, declarative conditions/mappings, timeout/correlation/approval/terminal
metadata and exposed swarm bindings. Removing references requires explicit review.
No approval execution is claimed before operational engine support.

## Verification

Schema compatibility/unknown cases, pointer escapes/missing/null/prototypes,
immutable mappings, router priority, runtime payload rejection, correlated joins,
cycle diagnostics, authoritative publishing, and real browser connections/control
editing/save-reload. Re-run prior suite and inspect actual browser output. Review
independently, push checkpoints, require CI, merge/cleanup and proceed008.
