# SWARM-007 completion report

Status: implemented and independently **ACCEPTED**. Corrected-checkpoint GitHub
verification remains a delivery gate before merge.

## Implementation and decisions

Added typed port drag connections, explicit static/dynamic compatibility choices,
manual mapped connections and full edge inspection. Settings persist delivery,
activation, correlation, FIFO/latest policy, required semantics, declarative
conditions/mappings and enabled state. Conditional and feedback paths have
separate labels/appearance. Data edges confer no conversation permission.

All seven control kinds have configurable typed ports and their specific routing,
join, mapping, approval or terminal metadata. Policy editing exposes finite bounds,
completion and public swarm interfaces. Port renaming preserves IDs; removal asks
before deleting affected connections/routes/bindings.

Compatibility proves only a conservative schema subset. Unsupported constructs
remain unknown. Unknown identity edges require a persisted dynamic-validation
choice; explicit mappings retain unknown warnings. Known incompatibility is
rejected. Backend publication validation repeats these checks and analyzes cycles
without a DAG restriction. Positive finite defaults are actual bounds; they do
not prove eventual successful completion.

Pure engine primitives implement bounded own-property JSON Pointer selection,
strict conditions, immutable mapping, first-match/fallback routers, actual
source/target payload validation and bounded run/node/correlation-scoped joins.
Scheduling, queue consumption, providers and approval execution remain later
milestones. ADR0007 records operator effects and future engine boundaries.

Adversarial tests exposed silent prototype-key normalization before validation.
Bounded JSON parsing now preserves own keys; Ajv validates original payloads using
own-property checks. Named `__proto__` schema-map entries Ajv cannot enforce are
rejected explicitly; ordinary payload keys remain preserved. Custom prototypes,
getters, sparse arrays, cyclic objects and excessive JSON are rejected.

Major files: domain flow compatibility/JSON/schema contracts; engine flow operators;
shared authoritative diagnostics; Studio connection/control/policy editors and
canvas integration; tests; Studio guide and ADR0007.

## Verification

| Check                                         | Result                                                          |
| --------------------------------------------- | --------------------------------------------------------------- |
| Full unit/integration suite                   | 222 tests across30files passed14.27s                            |
| Independent focused suite                     | 63 tests across8files passed6.38s                               |
| Updated independent SVG/helper/restart checks | 15 tests across3files passed2.09s; overlaps earlier suite       |
| Strict workspace types                        | Final exact-source workspace run passed                         |
| ESLint and formatting                         | Pass                                                            |
| Production build                              | Pass; initial shell495.69KB / Studio305.59KB before compression |
| Isolated Chromium regression                  | 15 tests passed54.6s                                            |
| Visual inspection                             | Native SVG labels visible and separated; screenshot below       |

Browser coverage includes actual handle dragging, edge selection/configuration,
condition/delivery persistence, feedback cycles, router editing and all previous
agent/canvas workflows. A strengthened real API test closes/reopens the application
and SQLite, then checks every configured edge property. Pure join/router/mapping
checks use deterministic payloads. UI response mocks are controlled fixtures;
no provider execution is represented as live.

Visual evidence: [typed feedback graph](assets/swarm-007-typed-feedback.png).
Review found overlapping opposed-edge labels. Native label coordinates now move
text and background together; browser assertions require both labels visible,
in view and nonoverlapping. An earlier CSS attempt hid labels and was replaced.
A repeated CLI test timed out under CPU contention; four Vitest workers preserve
all assertions and its five-second timeout. The isolated final suite passes.
The existing dependency `use no memo` bundler warning is retained.

## Acceptance and limitations

All nine criteria have automated evidence: compatible connections; invalid
direction/type rejection; duplicate rejection; deterministic mappings; router
selection; join correlation isolation; feedback representation; invalid-limit
rejection; and edge configuration surviving actual restart.

Structural reachability cannot prove model termination. Regex schema CPU isolation
remains a hardening limitation. Advanced declarations/public bindings use JSON
editors. Scheduling, approval execution and full conversational authorization
remain their numbered milestones. Browser history/command navigation still
requires saving before leaving an unsaved editor.

Next: SWARM-008 communication policies and complete swarm validation.
