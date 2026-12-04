# SWARM-008 independent implementation review

Verdict: **ACCEPTED** for the SWARM-008 design-time scope. SW008-R1 and
SW008-R2 are remediated; no unresolved findings remain. Final documentation
commit CI and merge remain delivery gates, not completed by this review.

## Scope

Reviewed the saved specification and implementation plan, implementation status,
master instructions, execution semantics, pure communication authorization,
shared validation and diagnostics, server authoritative catalog/version resolution
and publication gate, communication helpers/forms/matrix/inspectors, and canvas
mode/connection/diagnostic selection integration. No implementation files were
edited by this reviewer.

## Findings

### SW008-R1 — Major — unreachable completion passes authoritative validation

- Locations: `packages/shared/src/swarm-validation.ts` readiness propagation and
  `packages/shared/src/swarm-api.ts` completion validation.
- Evidence: a direct Node probe against the current built shared/domain modules
  created two input-free agents: `starter` has manual activation, while `blocked`
  has message activation. No conversation channels exist. The only data edge
  connects `blocked.result` to a required End input. With `completion: end_node`,
  `validateSwarmDesign` returns `[]`. Changing completion to `outputs_ready` and
  exposing `blocked.result` also returns `[]`.
- Impact: the sole available entry cannot reach either declared completion
  destination. The publication gate accepts a graph that can only stall or
  exhaust its budget; this violates the required missing entry/terminal behavior
  checks and invalid-graph publication prevention.
- Cause: readiness only produces a general error when its entire ready set is
  empty. End reachability starts from all other nodes, including unreachable
  message-only nodes; output completion does not check seed reachability.
- Required correction: validate declared completion against actual seed-reachable
  activation/readiness, preserving legitimate bounded seeded feedback and
  distinguishing structural reachability from a promise of eventual success.
  Return actionable affected entity identifiers. Add pure validator and backend
  publication regressions for both completion policies.
- Verification: independently reran both original probes against the refreshed
  built modules. End now returns `completion.end_inactive` with `nodeId: end`;
  output completion returns `completion.output_inactive` with the source node,
  port and binding identifiers. An enabled activating conversation grant from
  starter to blocked restores a valid result. Inspected shared/API regressions
  covering rejection, explicit activation, disabled grant, and persisted
  publication rejection.
- Status: remediated.

### SW008-R2 — Minor — binding diagnostics cannot focus their graph nodes

- Locations: `apps/web/src/features/studio/graph-view.ts` `diagnosticSelection`
  and shared `swarmSchemaDiagnostics`.
- Evidence: schema diagnostics under `inputs`/`outputs` deliberately contain
  `bindingId`; the graph selection helper considers only node and edge fields.
  A malformed exposed port schema/direction with a valid binding identifier and
  valid node target/source therefore selects no graph element, even though its
  associated nodes are present.
- Required correction: resolve binding identifiers to input targets/output source
  in the selection helper and add regressions for both binding directions.
- Verification: source now resolves input binding targets and output binding
  sources. Independently ran `apps/web/tests/graph-view.test.ts`: all 3 tests
  passed, including both binding directions and existing edge/channel focus.
- Status: remediated.

## Source assessment

- Messaging defaults to denial without exactly one enabled directional grant;
  typed data delivery provides no conversation grant. Explicit new UI grants
  initially permit only `conversation`; re-enabling preserves restrictions.
- Candidate model data is separate from trusted pinned policy/session/usage/clock
  context. Sender/run/session checks require current roster membership. Approval
  compares the entire normalized operation, including swarm version, channel and
  envelope; pending, stale, consumed or mismatched approvals deny authorization.
- UTF-8 envelope bounds, payload schema, count and sliding rate checks precede
  authorization. The helper returns effects only and documents the later atomic
  reservation/approval-consumption/persistence responsibility; it makes no claim
  of durable delivery or replay prevention by itself.
- The server resolves exact persisted agent versions and its own catalog inside
  the publication transaction. Drafts remain repairable. Missing runtime/tool/
  workspace/credential references become errors, while registered metadata with
  unavailable execution remains explicitly marked as a warning.
- Graph, matrix and per-agent controls use the canonical communication channel
  store, sharing normal edit/history persistence. Conversation handle routing is
  distinct from typed ports, and controls cannot be conversation endpoints.
- Server validation results bind to the exact immutable editor value submitted.
  Late responses for superseded values are discarded, and edits/replacement hide
  earlier results. This also avoids generation-reset collisions after publishing.
  Diagnostic selection resolves channel, data edge, node and public binding IDs.

## Verification

- Independently executed the two completion-reachability probes described in R1;
  initial versions returned no diagnostics; corrected versions reject both
  invalid graphs and accept explicit activating permission.
- Independently ran graph-view helpers: 3 tests passed in 357 ms.
- Independently reran the final graph-view, communication UI and engine policy
  tests: 19 tests across 3 files passed in 1.83 seconds.
- Lead reports exact code checkpoint `7b7eb05` full verification: 257 tests
  across 33 files passed in 22.69 seconds, lint passed, production build passed,
  and all 17 real browser tests passed in about one minute. These full-suite
  results were supplied by the lead, not independently rerun by this reviewer.
- Browser assertions cover matrix/graph direction and modes, policy editing,
  saved disable/reload, manual server validation, affected-node focus, input
  repair and successful publication without stale diagnostic reappearance.
- Independently inspected the communication screenshot, retained at
  `docs/reviews/assets/swarm-008-communication-policy.png`: Combined mode shows
  distinct solid data and dashed disabled conversation edges, zero errors and
  two explicit execution-unavailable warnings; no visible overflow.
- Lead reports both checkpoint GitHub CI runs `47280300560` and `47280199101`
  successful, including full typecheck/build/unit/browser checks. Final review
  documentation commit CI and verified merge remain delivery gates.
- Execution does not exist in SWARM-008; its future endpoint must call the
  authoritative validation gate before queueing work. Operational messaging and
  durable approvals remain SWARM-009/010/016 work. This acceptance does not claim
  those future integrations or live provider execution have been implemented.
