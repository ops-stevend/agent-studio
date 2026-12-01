# SWARM-006 implementation plan

Use the existing versioned domain graph and SQLite repositories. React Flow is a
projection; persist domain nodes, connections, instance overrides, positions and
viewport, never its transient selection/measurement state.

## Ownership

- Metadata agent: shared swarm API schemas and pure design diagnostics/tests.
- Backend agent: swarm CRUD/version/import/export/editor API and actual SQLite tests.
- Frontend agent: Studio canvas, graph/store/clipboard/autosave, inspector, tests.
- Lead: swarm library, routes/shell/packages, browser validation, documentation,
  independent review and GitHub delivery.

## Decisions

- Pin immutable published agents; explicit upgrades change only selected instances.
- Batch exact referenced versions into one transactional editor projection.
- Palette includes published history even when an owner has a newer draft.
- Serialize debounced autosave using revision CAS and edit generation. Preserve
  edits made during requests, stop on conflicts, and expose explicit recovery.
- Undo/redo transactions cover graph edits; copy remaps internal node/edge IDs.
- Render imported data and communication edges distinctly. Connection creation,
  advanced control configuration and full policy validation remain SWARM-007/008.
- Basic input/output/end controls are editable metadata, not executable handlers.
- New studio creates a persisted draft before opening autosave.
- React Flow13.0.3 registry peers support React18+; verify installed TypeScript API
  against official v13 docs rather than assuming v12 prop names.

## Verification

Real SQLite CRUD/CAS/history/import/export and 50-node editor projections; graph
transaction/clipboard/autosave concurrency tests; actual browser add/move/select,
inspector/undo/redo/paste, save/reload/viewport, explicit upgrades and library
round trips. Measure a representative 50-node interaction without invented FPS
claims. Run complete types/lint/unit/build/browser checks and independent review.

No real runtime, tool, scheduler or execution claims are introduced.
