# SWARM-006 independent implementation review

Final verdict: **ACCEPTED WITH MINOR FINDINGS**. R1–R6 are remediated; R7 is
a documented navigation follow-up. Corrected-checkpoint CI remains a delivery gate.

## Scope

Read SWARM-006, its saved plan, implementation status, existing architecture and
domain/versioning boundaries, shared swarm contracts and design diagnostics,
Fastify swarm APIs, published-agent palette projection, and the actual Studio
graph/store/autosave/inspector/canvas implementation and focused tests. Reviewer
owns only this report; implementation corrections belong to the integration team.

## Findings and remediation handoff

### SW006-R1 — Major — repeated autosave carries a stale embedded revision

- Requirement: autosave persists complete graph changes and displays meaningful
  conflict states; positions/configuration survive reload.
- Location: `apps/web/src/features/studio/autosave.ts`, snapshot/acknowledgment;
  `store.ts`, `acknowledge`; `api.ts`, `studioApi.save`.
- Evidence: acknowledgment changes `state.revision` but not `state.value.revision`.
  The next snapshot retains the original draft revision, while the request's
  `expectedRevision` advances. `DefinitionRepository.update` requires both to
  match and rejects the next ordinary save with HTTP409.
- Expected: every request carries the acknowledged owner revision in both its
  draft value and CAS token, even after undo restores an older historical value.
- Correction: rebase snapshot draft revision to the current owner token before
  submission, preserving newer edits and local undo history.
- Verification: successive real repository/API saves, edits during a deferred
  request, and undo after acknowledgment all save successfully without fabricated
  conflicts; real external stale writes still fail.
- Status: remediated. Corrected source independently inspected; focused tests
  and integrated browser evidence are described below.

### SW006-R2 — Major — local recovery export has an unsupported entity kind

- Requirement: graph JSON import/export round-trip; conflict recovery preserves
  unsaved local edits.
- Location: `apps/web/src/features/studio/Studio.tsx`, `exportLocal`.
- Evidence: local export sets envelope `kind: 'swarm'`; domain serialization and
  `/api/swarms/import` require `kind: 'swarm_definition'`.
- Expected: exported local drafts can be imported with their pins/layout/overrides.
- Correction: use the established domain serialization envelope/helper.
- Verification: export a dirty/conflicted local graph, import it through the real
  API, and compare graph, viewport, overrides and references.
- Status: remediated. Corrected source independently inspected; focused tests
  and integrated browser evidence are described below.

### SW006-R3 — Major — palette hides published agents with newer drafts

- Requirement: published reusable agents remain available for canvas assembly
  without silently changing existing pins.
- Location: `apps/web/src/features/studio/api.ts`, `usePublishedAgents`.
- Evidence: the initial hook calls `/api/agents?state=published`, which projects
  current drafts first and filters these owners out. Backend already supplies
  `/api/swarm-agent-library` with latest immutable publication per active owner,
  including owners whose next draft is in progress.
- Expected: palette shows the latest publication regardless of newer drafts.
- Correction: wire the dedicated published palette endpoint.
- Verification: publish agent, create/edit a newer draft, then add its unchanged
  published version visually; existing swarm pins remain unchanged.
- Status: remediated. Corrected source independently inspected; focused tests
  and integrated browser evidence are described below.

### SW006-R4 — Major — publication acknowledgment discards concurrent local edits

- Requirement: reliable complete-graph persistence and preservation of edits made
  during asynchronous operations.
- Location: `apps/web/src/features/studio/Studio.tsx`, `action('publish')`.
- Evidence: after flushing, publication awaits HTTP while the draft canvas,
  toolbar name, and inspector remain editable; its response unconditionally calls
  `store.replace`, discarding changes made during that request.
- Expected: publication locks graph mutation until complete, or preserves any
  newer local edits with explicit recovery instead of replacing them.
- Correction: enforce a publication mutation lock consistently across all entry
  points, or use generation-aware response integration.
- Verification: defer publication, attempt name/node/inspector changes, then
  resolve it; no user edits silently disappear and published history is immutable.
- Status: remediated. Corrected source independently inspected; focused tests
  and integrated browser evidence are described below.

### SW006-R5 — Minor — conversation handle IDs can collide with valid port IDs

- Requirement: each named port has a distinct stable React Flow handle; imported
  data and conversation edges remain distinct.
- Location: `components/CanvasNode.tsx` and Studio edge projection.
- Evidence: conversation handles use `communication:in`/`communication:out`;
  domain `IdSchema` explicitly permits these exact strings for input/output IDs.
  Thus two same-type handles can share one ID on a valid imported agent.
- Expected: conversation handles use a namespace unavailable to domain port IDs.
- Correction: use a reserved UI-only namespace consistently in handles/edge
  projection, without changing stable domain port identifiers.
- Verification: valid agents using both colliding port IDs retain distinct data
  and conversation handles and correct imported endpoints.
- Status: remediated. Corrected source independently inspected; focused tests
  and integrated browser evidence are described below.

### SW006-R6 — Minor — drag fallback ignores the dragged immutable version

- Requirement: adding instances pins the exact selected immutable definition.
- Location: `Studio.tsx`, `resolveAgent` and drop fallback.
- Evidence: drop payload includes `versionId`, but fallback accepts only its agent
  ID and obtains the version from the current palette page. If the palette changes
  during a drag, fallback can request an empty or different version.
- Expected: resolve the explicit `(definitionId, versionId)` from the drag payload.
- Correction: pass both IDs into the fallback fetch and verify the exact response.
- Verification: a drag remains bound to its original version across palette
  refetch/page changes; missing versions show an error instead of substitution.
- Status: remediated. Corrected source independently inspected; focused tests
  and integrated browser evidence are described below.

## Boundaries reviewed

Published agent references use exact immutable IDs. Instance schema whitelists
name, appended instructions, input defaults and reduced limits; it cannot add tool
or runtime permissions. Server publication checks missing refs, port endpoints,
input defaults and limit reductions transactionally. Full typed-edge compatibility,
communication policy, advanced controls and execution remain later milestones.
Copy remaps internal data/conversation endpoints and IDs while retaining stable
ports/version refs; deletion removes incident edges, exposed bindings and layout.

## Verification

Independent command:
`pnpm exec vitest run packages/shared/tests/swarm-api.test.ts apps/server/tests/swarm-api.test.ts apps/web/tests/studio.test.ts`

Result: **3 files, 25 tests passed** in 2.49 seconds. Initial autosave mocks checked
the CAS argument but not the embedded draft revision, so this green baseline did
not detect R1. No shared build or browser processes were run by this reviewer;
the lead owns those integrated checks.

Updated independent verification after remediation: **3 files, 29 tests passed**
in 1.93 seconds. New coverage checks actual SQLite successive autosave/undo
revisions, canonical local-export deserialization, reserved handle IDs, and
publication mutation locking. The dedicated palette endpoint and exact drag
version fallback were independently inspected in source. No unresolved confirmed
major or minor defect remains from R1–R6.

Lead's isolated complete Chromium run: **14/14 passed** in 48.3 seconds. Reviewed
actual test source, including drag/drop and movement assertions, independent
instances, inspector synchronization, undo/redo/copy/paste, save/reload, publication,
library history/import, 50-node selection/duplicate/undo, published-owner draft
palette visibility, and explicit pin upgrades. Independently inspected
`assets/swarm-006-canvas-50.png`: the grid, minimap, palette, inspector and validation
are visible. This proves tested interaction on a 50-node fixture, not an FPS or
universal scalability guarantee. An earlier run overlapped the lead's production
build and restarted the watched server; its three startup/screenshot failures were
excluded only after the isolated complete rerun passed.

Lead's complete unit suite before the last toolbar placement helper: **170 tests
across 23 files passed** in 17.29 seconds. Latest helper's **13 focused tests
passed**; reviewer inspected its bounded position search and source integration.
Final complete unit suite: **171 tests across 23 files passed** in 20.61 seconds.
Final strict types, lint, and production build passed. Corrected-checkpoint GitHub
CI remains a delivery gate and is not represented as passing by this review.

### SW006-R7 — Minor — unsaved navigation protection is incomplete

- Location: Studio navigation effect and shell command navigation.
- Evidence: before-unload and ordinary anchor guards do not intercept browser
  history traversal or imperative command-palette transitions. Navigation before
  autosave completes can discard local graph edits. This is the existing
  SWARM-005 navigation limitation rather than a failure of saved persistence.
- Expected/follow-up: use a router-level blocker for all internal navigation,
  retaining unload protection. Test cancellation and confirmation for links,
  back/forward and command navigation, including pending/failed autosaves.
- Status: accepted minor follow-up. Save before such navigation; document this
  limitation is recorded in `docs/SWARM_STUDIO.md`. Existing saved records and immutable versions
  are unaffected.

## Acceptance assessment

| Criterion                              | Evidence                                                                         |
| -------------------------------------- | -------------------------------------------------------------------------------- |
| Agents added visually                  | Real drag/drop and add controls in Chromium                                      |
| Independent instances                  | Graph tests and browser instance overrides                                       |
| Positions/configuration survive reload | SQLite API tests and browser save/reload/movement                                |
| Consistent undo/redo                   | Gesture/history tests, actual repository saves after undo, browser operations    |
| Selection/inspector synchronization    | Browser selected-name assertions and 50-node selection                           |
| Reusable edits preserve existing pins  | Exact editor projections and browser explicit upgrade flow                       |
| Export/import graph round-trip         | Domain serialization, real HTTP graph round-trip, browser library import         |
| Usable with 50 nodes                   | SQLite/editor fixture, browser load/selection/duplicate/undo, durable screenshot |

No explicit SWARM-006 acceptance criterion remains unmet. Execution, typed
connection creation/compatibility, advanced control configuration and full
communication authorization remain later milestones. The palette's generic
metadata and unavailable execution controls do not claim live integrations.
Exports preserve exact external agent references rather than bundling agent
versions; unresolved imports remain drafts with diagnostics and cannot publish.
Version-history pagination is deterministic UUID ordering, not chronology.

Next specification: **SWARM-007**, after delivery checks and merge.
