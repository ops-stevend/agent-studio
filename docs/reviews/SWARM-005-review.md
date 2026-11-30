# SWARM-005 independent implementation review

Status: review in progress; final browser and milestone-wide evidence pending.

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
- Status: source correction and independently passing component regression are
  present; final real-browser evidence pending below.

### SW005-R2 — Minor — validation diagnostics discarded

- Requirement: invalid schemas and duplicate port names are rejected usefully.
- Location: `apps/web/src/features/agents/AgentBuilder.tsx`, `perform` catch.
- Evidence: initial catch displayed only the generic HTTP400 error, discarding
  server field diagnostics. The API client now parses these diagnostics.
- Expected: rejected saves show field paths/messages while preserving edits.
- Correction: transfer `ApiError.diagnostics` into editor diagnostic state.
- Verification: invalid schema/duplicate-name browser flows show diagnostic paths.
- Status: source correction is present; final evidence pending below.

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

## Acceptance review

Backend/domain evidence covers configurable roles and arbitrary ports,
schema/default/example rejection, stable IDs after rename, persisted reloads,
immutable publications, draft/copy/version lifecycle, JSON configuration
round-trip, unresolved reference preservation, conventional runtime credential
rejection, bounded malformed input, and actual SQLite filters before pagination.

Final verdict remains **BLOCKED** pending integrated browser evidence and final
verification. This is an evidence gate, not an assertion that the implementation
cannot be completed.
