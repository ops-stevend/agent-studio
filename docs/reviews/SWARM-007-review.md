# SWARM-007 independent implementation review

Final verdict: **ACCEPTED**. SW007-R1 is remediated; no new unresolved
SWARM-007 finding remains. Corrected-checkpoint CI remains a delivery gate.

## Scope

Reviewed SWARM-007, its saved implementation plan, current implementation status,
the existing domain/persistence/security boundaries, conservative flow-schema
compatibility and cycle analysis, shared authoritative design diagnostics, engine
flow operators, and the actual connection/control/declaration/policy editor code
and tests. Implementation code was not edited by this reviewer.

## Findings

The metadata agent's prototype-key and own-property fixes are complete and
independently verified below. The visual finding below is remediated.
Existing navigation limitations from SWARM-005/006 remain separate documented
follow-up work.

### SW007-R1 — Minor — opposed feedback edge labels overlap

- Requirement: render connection labels and distinguish conditional/feedback paths
  visually.
- Location: Studio edge projection and default React Flow edge label placement.
- Evidence: independently inspected the initial screenshot at
  `assets/swarm-007-typed-feedback.png`; the two
  opposed feedback connections share a label position between the agent nodes,
  so their labels are superimposed and cannot be read separately.
- Expected: opposed paths have distinguishable labels and remain independently
  selectable without changing persisted edge IDs/policies.
- Recommended correction: introduce deterministic path/label separation for
  opposite directions, with a regression for the opposed pair.
- Verification: corrected real browser screenshot shows distinct readable labels;
  existing connection editing/persistence tests continue to pass.
- Status: remediated. The first CSS-offset attempt failed visual inspection;
  the replacement native SVG edge/label implementation and strengthened browser
  assertions pass. Independently inspected the final artifact: both full labels
  are visible in separate rows between the nodes, including the conditional
  completion label and the output feedback label.

## Source assessment

- Compatibility proves inclusion only for its supported subset. Unknown features,
  references and uncertain mapped selections remain unknown; identity mappings
  require an explicit persisted dynamic-validation choice. Explicit mappings with
  unknown compatibility retain warnings. Known incompatible contracts block
  publication, including when dynamic mode is selected.
- JSON Pointer selection checks own properties and array indices, distinguishes
  missing from present null, and cannot traverse prototypes or evaluate scripts.
  Conditions use supported typed comparisons and structural JSON equality.
- Mapping operators clone data, fail on missing selections, and bound amplified
  output bytes/value counts before repeatedly cloning selected input values.
  Connection projection validates actual source and target payloads independently
  of static compatibility and returns explicit delivery/activation/queue metadata.
- Routers use first-match ordering with explicit fallback and validate selected
  port payloads. Joins validate exact run/node/correlation, input port/cardinality,
  reloaded state, monotonic injected time, and accumulation bounds. Terminal joins
  cannot emit again; late input is excluded from deadline results.
- Enabled cycles, including self-loops, remain representable. Positive finite
  activation/time defaults are valid bounds; explicit null/zero/malformed limits
  fail schema parsing. Configured End/output completion references and cycle
  reachability are checked. Warnings correctly avoid promising that a structural
  route or a budget guarantees successful completion.
- UI connections reference stable node/port IDs, separate conversation handles,
  reject duplicate endpoints/direction/type errors, and persist all configured edge
  policies. All seven controls are editable declarations. Port removal reviews
  incident data edges, router routes/fallback and exposed bindings before removal.
  Invalid declaration buffers remain visibly unapplied rather than executing or
  replacing valid graph state.

## Supplemental independent probe

Ran a bounded source-level comparison probe using 19 representative primitive,
union, object, array and finite-value schemas against 18 JSON payloads. For all
**91 pairs reported compatible**, no source-valid/target-invalid payload
counterexample was found. This is supplemental evidence for that finite sample,
not a proof of arbitrary JSON Schema subsumption.

## Verification and remaining gates

Independent focused command:

`pnpm exec vitest run packages/domain/tests/flow-compatibility.test.ts packages/domain/tests/json-values.test.ts packages/domain/tests/contracts.test.ts packages/engine/tests/flow-operators.test.ts packages/shared/tests/swarm-api.test.ts apps/web/tests/studio-connections.test.ts apps/web/tests/studio-connections-ui.test.tsx apps/web/tests/control-editors.test.tsx`

Result: **8 files, 63 tests passed** in 6.38 seconds. These tests exercise source
and built package integration, real payload rejection, mapping amplification,
prototype preservation/rejection, correlated join isolation/timeouts, cycles,
connection policies, and actual React declaration/connection editor behavior.

Lead's complete unit suite: **220 tests across 29 files passed** in 33.28 seconds.
Complete types, lint and production build passed. Isolated complete Chromium run:
**15/15 passed** in 55.5 seconds. Its screenshot exposed SW007-R1, so test success
does not substitute for visual remediation. Corrected-checkpoint checks/CI remain
delivery gates. This reviewer does not run shared builds or browser processes.

After the label fix, independently ran
`pnpm exec vitest run apps/web/tests/studio-connections.test.ts`: **6/6 passed**
in 420 ms. The helper groups edges by unordered node pair and orders by stable
source/target/edge IDs, producing separate symmetric label/background offsets
without changing domain edges. Reordering input edges preserves the offsets.

Lead's isolated final unit suite after that fix: **221 tests across 29 files
passed** in 15.10 seconds. Vitest's `maxWorkers: 4` bounds resource contention;
reviewed this as legitimate scheduling, with no assertion or timeout weakening.
An earlier contended subprocess timeout is not treated as a clean run, and the
isolated full rerun supplies the passing evidence. Final browser artifact and
corrected-checkpoint CI remain pending. A subsequent 15/15 browser run still
produced a screenshot with missing labels after the CSS-offset attempt; that run
does not close SW007-R1. Visual inspection is an additional gate beyond tests.

Reviewed the replacement native SVG `DataEdge`: `getBezierPath` and `BaseEdge`
receive adjusted label coordinates so measured text/background remain together
without overriding their CSS transforms. The actual browser case now asserts two
labels are visible, in the viewport, and have non-overlapping vertical bounds
before screenshot capture. Independently ran
`pnpm exec vitest run apps/web/tests/studio-data-edge.test.tsx apps/web/tests/studio-connections.test.ts apps/server/tests/swarm-api.test.ts`:
**3 files, 15 tests passed** in 2.09 seconds, including real application/database
close/reopen preservation of the complete edge configuration. Final screenshot
and complete post-correction checks remain pending.

Pure data operators are available for deterministic tests; durable scheduling,
delivery queues, correlation-ID assignment, human approval execution and external
runtime effects remain future milestones. Actual payload validation is required
when those delivery services integrate these operators. Regex CPU isolation is
still the previously documented hardening limitation, not supplied by byte/depth
bounds or static compatibility.

## Final verification and acceptance

After the native SVG fix, the lead's isolated complete suite passed: **222 tests
across 30 files** in 14.27 seconds. Complete Chromium: **15/15 passed** in 54.6
seconds, including the strengthened SVG visibility, viewport and non-overlap
assertions. Final complete strict typecheck (apps, packages, tests and tooling),
lint and production build passed. Corrected-checkpoint GitHub CI is pending and
is not represented as passing.

Independently viewed the final `assets/swarm-007-typed-feedback.png`. The two
feedback labels are readable and separated; the conditional path, all seven
control choices, router node, finite-cycle warning and unavailable execution
status are visible. The initial screenshot and failed CSS attempt informed the
remediation; passing functional tests alone were not treated as visual acceptance.

| Acceptance criterion                          | Evidence                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------- |
| Compatible output/input ports connect         | Helper/UI tests and actual browser handle drag                             |
| Direction/known type conflicts rejected       | Domain/helper/UI tests and authoritative shared publication diagnostics    |
| Duplicate connections prevented               | Domain uniqueness and helper/UI tests                                      |
| Deterministic transformations                 | Mapping/pointer/condition operator tests, including bounds/prototype cases |
| Router selects expected outputs               | First-match/fallback and payload tests                                     |
| Correlation groups remain isolated            | Run/node/correlation join tests and reloaded-state validation              |
| Feedback cycles representable                 | SCC/self-loop tests and actual opposed browser connections                 |
| Invalid unbounded cycles rejected             | Positive finite policy schemas and invalid-limit publication diagnostics   |
| Saved connections survive application restart | Real app/database close/reopen test preserves complete configuration       |

No explicit SWARM-007 acceptance criterion remains unmet. Static validation is
intentionally conservative and does not claim general schema subsumption or future
termination success. Pure operators validate actual values; durable scheduling,
queue delivery and operational approval/runtime enforcement remain subsequent
milestones. Existing unsaved back/forward/command-navigation and regex CPU
isolation limitations remain documented follow-ups from earlier work, not newly
claimed capabilities.

Next specification: **SWARM-008**, after final delivery checks and merge.
