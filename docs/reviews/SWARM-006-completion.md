# SWARM-006 completion report

Status: implemented and independently accepted with minor findings. Corrected
GitHub delivery checks remain required before merge.

## Implementation and decisions

Added the React Flow13 visual Studio and reusable Swarm Library. Users can add
published agents by drag/drop or accessible buttons, instantiate independently,
select/move/delete/duplicate, copy/paste internal graph edges, undo/redo, pan/zoom,
fit/minimap, snap, and persist layout/viewport. Each typed port uses its stable ID;
conversation handles use a reserved separate namespace. Inspectors edit approved
instance overrides and explicitly upgrade pinned versions. Basic input/output/end
control metadata is editable; advanced controls/connection authoring remain007.

The library provides search/state filters, creation, duplication, archive,
immutable publication/history, and JSON import/export. Exact referenced agent
versions are returned in one transactional editor projection. A palette query
includes published history even when its owner has a newer draft. No migration
was required. Autosave serializes CAS requests with generation tracking, rebases
embedded revisions, preserves edits made in flight, pauses on conflicts, and
supports local export/reload. Publication locks mutations while awaiting results.

Major files: `apps/web/src/features/{studio,swarms}`, root routes/shell,
`apps/server/src/swarm-api.ts`, database publication queries, shared swarm API and
design diagnostics, unit/browser tests, ADR0006 and Studio user guide.

## Verification and review

- Final full unit/integration suite: **171 tests across23files passed20.61s**.
- Workspace strict types, ESLint/Prettier and production build pass. Initial shell
  bundle498.60KB, Studio286.92KB before compression; route loading remains lazy.
  Rolldown reports a dependency `use no memo` directive warning; not suppressed.
- Final isolated Chromium suite: **14 tests passed48.3s**, covering drag/drop,
  actual node movement, independent instances, inspector/undo/copy/paste, save and
  reload, immutable swarm history/import, a50-node graph, published-owner drafts,
  explicit version upgrades, and all prior shell/Agent Builder workflows.
- Visual evidence: [50-node canvas](assets/swarm-006-canvas-50.png), inspected.
- Independent29focusedtests passed, with six confirmed findings remediated:
  embedded autosave revision, recovery export format, published palette with a
  newer draft, publication edit race, handle namespace collision, exact dragged
  version resolution. Actual SQLite repeated-save/undo regression added.
- A concurrent production build restarted the watched development host during one
  full browser run, invalidating it; final browser verification runs in isolation.
- Initial checkpoint CI caught database-file formatting; corrected locally.

Tests use actual temporary SQLite/Fastify APIs and Chromium; frontend unit mocks
and metadata fixtures are explicitly controlled. No provider execution is claimed.

## Acceptance and limitations

All eight acceptance criteria have automated evidence: visual adding, independent instances,
layout persistence, consistent undo/redo, selection/inspector synchronization,
immutable version pins, graph round-trip and practical50-node interaction.

Swarms export version references rather than bundling agent definitions. Missing
pins remain visible in drafts and block publication. Full compatibility and
communication policy validation arrive007/008; deterministic execution009. History
pages use opaque UUID order. Browser history/command navigation still require
saving before leaving an unsaved editor. OS clipboard is not required; editor
clipboard remaps internal IDs. No runtime status, exact performance rate or live
provider results are invented.

Next: SWARM-007 typed data connections and control nodes.
