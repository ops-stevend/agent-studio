# SWARM-005 independent implementation review

Final verdict: **ACCEPTED WITH MINOR FINDINGS**.

## Scope and evidence

Reviewed SWARM-000/005, the independent review prompt, implementation status,
architecture/security/data-model documents, ADR0001–0004, the actual domain
extensions, shared configuration contracts, metadata registries, database filters,
Fastify routes, library/builder source, and focused tests. No implementation code
was changed by this reviewer.

Independent command:

`pnpm exec vitest run apps/server/tests/agent-api.test.ts packages/domain/tests/agent-builder.test.ts packages/shared/tests/agent-api.test.ts packages/database/tests/definitions.test.ts`

Result: **4 files, 28 tests passed**. Tests use real isolated SQLite and injected
HTTP; runtime/tool integrations are metadata fixtures and never execute.

`pnpm exec vitest run apps/web/tests/agents.test.tsx`: **1 file, 5 tests passed**,
including initial empty fields, malformed JSON buffer retention across tabs,
unsaved edits after conflict, immutable historical controls, stable port identity,
and actual library filter request construction.

After remediation, independently reran
`pnpm exec vitest run apps/server/tests/agent-api.test.ts packages/shared/tests/agent-api.test.ts apps/web/tests/agents.test.tsx`:
**3 files, 24 tests passed** in 7.08 seconds. This includes sanitized duplicate-port
and schema HTTP diagnostics and the ordinary-link unsaved-change confirmation.

Lead verification evidence: **139 tests across 20 files passed** before the last
diagnostic regressions; strict types, lint, and production build passed. Final
Chromium run: **11/11 passed** in 36.8 seconds, including the prior eight shell
cases and the new lifecycle, four-role creation, and invalid-schema/duplicate-name
diagnostic flows. Reviewed actual browser test source and independently inspected
`assets/swarm-005-builder.png`, including the live preview and diagnostic display.
Lead's final expanded suite: **141 tests across 20 files passed** in 17.92
seconds; final strict types and lint passed. The final production build is being
rerun after a previous passing build. Corrected-checkpoint GitHub CI remains a
delivery gate: the earlier checkpoint failed the now-remediated generic diagnostic
browser assertion and is not represented as passing by this review.

The implementation preserves owner revision CAS, immutable published rows,
server-assigned creation/import identities, stable port IDs, bounded schemas and
entity serialization, parameterized pre-pagination filtering, and safe
credential/workspace label projections. Runtime execution is explicitly
unavailable; tool registry defaults empty. These are appropriate boundaries for
SWARM-005 before adapter/registry milestones.

## Findings and remediation handoff

### SW005-R1 — Major — empty library filters rejected

- Requirement: users can view/search/filter the agent library.
- Location: `apps/web/src/features/agents/AgentLibrary.tsx`, filter construction.
- Evidence: original component serialized `state=&runtimeId=` on every request;
  direct Fastify injection of its default URL returned HTTP400 with diagnostics
  `/state` and `/runtimeId`. Server correctly requires valid enum/opaque IDs when
  optional fields are supplied.
- Expected: unset filters are omitted and the initial library loads.
- Correction: omit empty optional filters; retain strict server validation.
- Verification: component regression must check the actual default query and
  selected filter values; real browser must load the library.
- Status: remediated; independent component regression and lead's real-browser
  lifecycle/library evidence pass.

### SW005-R2 — Minor — validation diagnostics discarded

- Requirement: invalid schemas and duplicate port names are rejected usefully.
- Location: `apps/web/src/features/agents/AgentBuilder.tsx`, `perform` catch.
- Evidence: initial catch displayed only the generic HTTP400 error, discarding
  server field diagnostics. Subsequent browser verification also exposed generic
  server Zod messages. The API client now parses diagnostics, the editor displays
  them, and the server reuses shared sanitized diagnostics that retain safe known
  duplicate/schema explanations without echoing submitted values.
- Expected: rejected saves show field paths/messages while preserving edits.
- Correction: transfer `ApiError.diagnostics` into editor diagnostic state.
- Verification: invalid schema/duplicate-name browser flows show diagnostic paths.
- Status: remediated; independent HTTP/shared regressions and the lead's
  invalid-schema/duplicate-name browser assertions pass.

### SW005-R3 — Minor — history pagination claims chronology

- Requirement: revision history accurately represents stored versions.
- Location: `apps/web/src/features/agents/AgentBuilder.tsx`, history pagination.
- Evidence: controls originally said “Latest versions” and “Older versions”, but
  `DefinitionRepository.versions` and ADR0003 explicitly sort ascending by version
  ID; generated IDs are random UUIDs, not chronological cursors.
- Expected: controls describe actual first/next pages, or ordering becomes
  chronological with an appropriate cursor.
- Correction: use “First page” and “Next page”.
- Verification: inspect final labels and retain existing version cursor tests.
- Status: corrected source labels independently inspected; no remaining defect.

### SW005-R4 — Minor — some in-app navigation can discard unsaved edits

- Requirement: reliable editing experience; saved configuration persistence is
  unaffected and no explicit SWARM-005 acceptance criterion requires autosave.
- Location: `apps/web/src/features/agents/AgentBuilder.tsx`, navigation effect;
  shell command-palette navigation.
- Evidence: the guard intercepts ordinary anchor clicks and `beforeunload`, but
  browser history traversal and imperative command-palette routing do not pass
  through either guard. The editor stores unsaved values in component state.
- Expected: all route transitions provide the same discard confirmation.
- Recommended correction: adopt a router-supported blocker for all internal
  transitions, retaining the existing unload warning and dirty form state.
- Verification: browser back/forward, ordinary links, and command navigation all
  preserve edits when cancellation is selected and leave only after confirmation.
- Status: accepted minor follow-up; accurately documented in `docs/AGENT_BUILDER.md`.

## Acceptance review

Backend/domain evidence covers configurable roles and arbitrary ports,
schema/default/example rejection, stable IDs after rename, persisted reloads,
immutable publications, draft/copy/version lifecycle, JSON configuration
round-trip, unresolved reference preservation, conventional runtime credential
rejection, bounded malformed input, and actual SQLite filters before pagination.

All explicit SWARM-005 acceptance criteria have implementation and test evidence.
The remaining minor navigation limitation does not change saved records or
published history. Future runtime execution, registered tool integrations, secret
storage, hostile-regex CPU isolation, and chronological history pagination are
explicitly outside this milestone's implemented scope and remain documented.
Arbitrary free text is not guaranteed secret-free; conventional runtime credential
keys are rejected and credential-store locators are omitted from projections.

Next specification: **SWARM-006**, after the final delivery checks and merge.
