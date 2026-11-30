# SWARM-005 completion report

Implemented and independently accepted with minor findings. GitHub delivery
is recorded in the implementation tracker and PR#6.

## Changes and decisions

Added a real Agent Library and tabbed custom Agent Builder with identity, runtime,
typed port, tool-grant, and behavior configuration. Library operations include
search/filter, create, duplicate, archive, import/export, and immutable history.
Ports retain stable IDs through renaming, reordering, duplication and import.
JSON buffers survive tab changes; validation errors identify fields and preserve
local edits. Published versions are read-only, with explicit fresh draft creation.

Fastify APIs use SQLite repositories and owner revision CAS. Filters apply before
cursor pagination. Creation/import assign fresh agent identities and metadata.
Catalog projections expose reference labels without secret locations or workspace
paths. Configuration-only descriptors explicitly report execution unavailable;
the default tool catalog is empty. ADR0005 explains these boundaries. Retry
configuration adds compatible parse defaults without rewriting historical JSON.
Lazy feature routes keep the additional agent validation bundle out of initial
shell loading.

Major files: `apps/web/src/features/agents`, root routes/shell/API client,
`apps/server/src/agent-api.ts`, database definition filters, domain role/retry and
credential validation, runtime/tool metadata, `packages/shared/src/agent-api.ts`,
focused tests, browser scenarios, and Agent Builder guide/ADR0005.

## Verification

- Unit/integration suite: **141 tests across 20 files passed** (17.92s).
- Chromium suite: **11 tests passed** (36.8s), including full lifecycle, four
  arbitrary roles, actionable invalid-schema/duplicate-port diagnostics, and all
  prior shell workflows.
- Strict workspace types, ESLint/Prettier, and final production build passed;
  corrected-checkpoint CI remains required before merge.
- Browser screenshot inspected: [builder](assets/swarm-005-builder.png).
- Backend tests use real temporary SQLite databases and Fastify injection. Browser
  tests use actual local APIs/SQLite. Component responses and tool descriptors are
  controlled test fixtures. **No live AI execution has been tested or claimed.**

The independent review found empty optional library filters, discarded diagnostic
messages, and misleading chronological history labels. Corrections include
regression coverage. Browser verification additionally exposed overgeneric server
validation errors; shared value-free diagnostics now preserve actionable messages.
One unit run under simultaneous browser startup timed out in the existing CLI
process test; a serialized full run passed without changing timeout or assertions.

## Acceptance and limitations

All nine SWARM-005 acceptance criteria have automated evidence: blank custom agent,
arbitrary ports, invalid schema/duplicate rejection, stable IDs, persisted reload,
immutable publication, duplicate/version lifecycle, configuration JSON round-trip,
and engineering/research/email/QA roles through the same editor.

Runtime invocation, protected credential storage, executable tools and swarm
execution remain later milestones. Unknown references are preserved with warnings;
execution must resolve and authorize them later. Inline runtime credential keys
are rejected, but intentionally pasted secrets in arbitrary instructions cannot
be identified reliably. History pages use UUID order, not chronology. Ordinary
links confirm unsaved changes; browser history and command-palette navigation
still require saving first. The initial shell chunk retains Vite's 500KB warning;
the additional agent feature is loaded separately. None of these limitations
claims provider functionality that is unavailable.

Next specification: SWARM-006 visual swarm canvas.
