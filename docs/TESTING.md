# Testing

Status: SWARM-001 Vitest, Playwright, and CI harness implemented.

Root commands: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`,
and `pnpm build`. GitHub Actions runs all checks after frozen dependency installation.
Use Node24 and pnpm12.23.0. See the root README for browser installation.

SWARM-001 verification has passed 21 backend tests and two Chromium browser tests.
The first browser test uses the actual backend and checks its returned timestamp;
the second explicitly intercepts a failed network request, then restores the
real backend and checks recovery. No live AI integration is claimed.

SWARM-002 adds 43 domain tests, bringing the root suite to 67. Coverage includes
universal role fixtures, strict definitions/defaults, distinct edge contracts,
all execution entities, exhaustive lifecycle legality, schema safety/bounds,
versioned serialization, exact version pins, reduced overrides, and deep snapshot
immutability. Domain tests are also checked by TypeScript. Browser behavior is
unchanged; full GitHub CI still runs its existing end-to-end suite.

SWARM-003 brings the root suite to 93 tests, including 26 isolated SQLite cases.
Tests exercise reopen durability, raw SQL immutable-history guards (including
REPLACE), cross-run foreign keys, exact version pins, stale writers on separate
connections, transaction rollback, cursor pagination, migration rollback/checksums,
WAL-safe backups, metadata-only credentials, and actual CLI `.env` path resolution.
Browser tests use a unique temporary database instead of the user's project data.
The actual scheduler and provider integrations remain unimplemented.

SWARM-004 brings the root suite to 112 tests across 16 files and the browser suite
to eight Chromium cases. New coverage verifies frontend response validation,
network/conflict handling, safe UI-only layout persistence, component accessibility,
escaped JSON, actual dashboard projections and revisioned settings, all routes,
keyboard resizing/modal focus, responsive accessible names, and measured button
contrast in both themes. Production dark/editor screenshots are saved under
`docs/reviews/assets/`; the independent reviewer inspected them. Browser test
response fixtures are distinct from real local API/SQLite checks; no live AI
integration is claimed.

SWARM-005 adds domain/configuration, repository/API, frontend, and browser coverage
for the Agent Library and Builder. Domain tests check arbitrary role descriptions,
historical parsing defaults, total retry attempts and delay bounds, recursive inline
credential rejection, and legitimate token/password port contracts. Shared contract
tests check valid common port presets, configuration schemas, optional declared
reasoning schemas, unavailable execution metadata, unresolved-reference warnings,
and fixture tool grant/revoke validation. Tool fixtures have no executors.

API and browser acceptance coverage uses actual local SQLite definitions for
CRUD, draft editing, port stability and validation, immutable publishing/history,
duplication, archive, import/export, reload persistence, and stale-revision handling.
Browser requests that are deliberately intercepted to test error recovery remain
explicit fixtures. This milestone does not exercise provider SDKs, actual agent
runs, secret storage, tool invocation, memory execution, or retry scheduling.
Exact final command results and acceptance evidence belong in the milestone
implementation status and independent review report; test presence alone is not
an acceptance claim.

SWARM-006 shared design tests cover exact version
resolution, unique editor projections, unresolved draft references, valid/reduced
instance overrides, structural endpoints, exposed bindings, layout membership,
safe diagnostics, and JSON bounds. Server tests use isolated SQLite databases to
cover the published palette when owners have newer drafts, persisted graphs and
viewports, explicit pins/upgrades, stale revisions, immutable publication/history,
library mutations, import/export, and publication rollback for design errors.

Editor unit tests cover independent instances, internal-connection copy/paste with
ID remapping, node removal cleanup, gesture-level undo/redo, explicit upgrade
guards, and autosave acknowledgments/conflicts while newer edits remain local.
Browser scenarios target adding/editing/selecting nodes, undo/copy/paste, reload
persistence, viewport restoration, and a 50-node canvas. A deterministic 50-node
graph is an editor scalability fixture, not simulated agent execution. Exact
passing results, measured browser behavior, independent review, and acceptance
remain tracked in the milestone status/review documents. No provider integration,
conversation routing, tool invocation, or execution performance is claimed.

SWARM-007 domain tests cover the conservative
compatibility subset, unknown results, mapped schema inference, integer widening,
objects/arrays/constants, finite default bounds, and enabled feedback components.
Shared tests exercise authoritative endpoint resolution, static/dynamic decisions,
known-incompatible rejection, completion destinations, and draft/publication
diagnostics. Pure engine tests cover pointers, conditions, mappings, router
selection, joins scoped by run/node/correlation, and adversarial own-property data.

Lossless JSON regressions check nested own prototype-named keys through entity
round trips, API request schemas, mapping fields, schema example/default data, and
typed layout dictionaries. Payload tests validate original values, reject extra
own keys when prohibited, require own rather than inherited fields, and explicitly
reject unsupported named schema-map entries. Unsafe accessor/prototype/cycle/sparse
array inputs remain rejected before cloning. Editor/browser tests target typed
connection creation and configuration, control editors, feedback visualization,
policy/public bindings, persistence, and unknown/incompatible feedback.
Final pass/fail results, independent review, and acceptance remain in milestone
status/review documents; these descriptions do not claim live runtime or durable
execution verification.

SWARM-008 adds deterministic communication-policy tests and authoritative graph
validation regressions. Policy cases cover directional deny-by-default grants,
disabled channels, agent identity/session matching, allowed message types, UTF-8
envelope byte limits, payload schemas, count/rate limits, approval decisions, and
recipient-activation effects. These tests call the pure policy gate with explicit
trusted-context fixtures; they do not demonstrate durable message delivery,
transactional reservation, approval-service execution, or provider calls.

Shared validator tests cover registered configuration schemas, unsupported tool
permissions, unresolved runtime/tool/workspace/credential references, required typed
inputs, public binding compatibility, control configuration, and enriched entity
diagnostics. Registered custom metadata stays publishable with execution-unavailable
warnings. Tests reject unseeded feedback and accept seeded data/conversation loops
under finite bounds. Completion regressions distinguish an isolated valid starter
from an inactive message-only branch: End/output destinations must become reachable
through actual activation permissions and typed-input readiness. Enabling an
activating channel makes the corresponding valid graph publishable; disabling it
removes that activation path.

Server cases use actual isolated SQLite definitions and Fastify requests to prove
that both APIs share configured metadata, pinned historical configurations receive
authoritative validation, invalid drafts remain editable, and invalid publication
leaves revision/history unchanged. Frontend validity claims cannot replace these
checks. Editor/browser coverage exercises graph-mode switching, channel and matrix
editing, directional permission inspection, diagnostics, persistence, and independent
data/conversation relationships. Final results and independent acceptance remain
in the milestone reports; this coverage description claims neither a run-entry
endpoint nor successful agent execution. SWARM-009 must add execution-entry
rejection tests when that endpoint exists.

Use Vitest for domain, repository, engine, runtime contract, and policy coverage;
isolated temporary SQLite databases for persistence; and Playwright for browser
workflows. Cover meaningful acceptance behavior, authorization boundaries,
concurrency, retries, restart recovery, and regressions.

Distinguish evidence:

- Deterministic/demo: simulated agents exercise real orchestration.
- Mocked: controlled SDK responses verify adapters, not actual providers.
- Live: opt-in provider calls verify real credentials and SDK behavior.

Missing credentials mean live verification is unverified or blocked. Agent-reported
test results remain claims unless supported by independently recorded evidence.

For each milestone, record exact verification commands, outcomes, unmet criteria,
and limitations in its completion report and implementation status. SWARM-020
requires acceptance traceability, security/reliability review, browser inspection,
and measured representative performance, including graphs of at least 50 nodes.

Vitest runs at most four workers to bound CPU contention on shared hosts. CLI
subprocess integration tests retain their assertions and five-second timeout;
run browser verification separately from production/package builds because the
development watcher restarts when package output changes.

## SWARM-009 evidence

The final local suite passes 314 unit/integration tests and 19 Chromium tests.
Deterministic simulated agents exercise actual SQLite orchestration, including
parallelism, joins, feedback, pause/cancel, fencing, duplicate workers, on-disk
restart, uncertainty/reconciliation, approval controls and stall detection.
Independent review probes cover the corrected completion/recovery defects.
The browser run page shows persisted results and saves a reviewed screenshot.
No provider SDK mocks or live AI calls are claimed by this milestone. See
[completion report](reviews/SWARM-009-completion.md) for commands and limits.

## SWARM-010 evidence

Final local verification passes369unit/integration tests in44files and20Chromium
tests. A published two-agent simulated team performs five actual durable turns:
delegate, submit, revise, resubmit, accept. Independent probes reproduce and verify
fixes for task/default readiness and invalid-transition rejection audits. Storage
probes cover immutable inbox ordering, fenced processing, rollback and authority.
Approval tests cover operationbinding, reservations, replay/expiry, crash recovery,
pause/cancel and no model reexecution. No live provider integration is implied.
See the [completion report](reviews/SWARM-010-completion.md).
