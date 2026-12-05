# SWARM-011 API/UI integration review

Independent review of the saved specification and plan, master instructions,
implementation status, architecture/security/execution documentation, server
registration/catalog/run API, shared HTTP schemas, browser runtime controls,
runtime metadata/registry exports and API/browser integration tests.
Production code was not edited. No builds or browser processes were run.

## Verdict

**Accepted within reviewed API/UI scope** after I011-01 remediation and independent
retest. Reviewed API/UI boundaries pass
source inspection and targeted deterministic integration verification. This is
not live provider verification; SWARM-012/013 remain responsible for SDKs and
credential-backed checks. Browser execution remains the lead agent's gate.

## I011-01 — public runtime catalog can override registered adapter truth (resolved)

Original severity: medium. `apps/server/src/app.ts:101` constructs the catalog with
`{ runtimes: registry.catalog(), ...options.agentCatalog }`. Consequently the
existing `agentCatalog.runtimes` injection replaces executable adapter identities,
versions, configuration schemas and capabilities with independent descriptors.
`buildAgentCatalog` then serves those replacements to the browser and uses them
for agent/swarm design validation. An injected descriptor can claim support for
persistence/model/workspace unsupported by the adapter, hide a valid adapter, or
advertise an unregistered executable adapter. The existing metadata-only test
itself supplies an executable descriptor with no registered adapter.

The runtime start boundary still checks registry membership and adapter-specific
configuration, and the engine independently enforces persistence, workspace,
tools and accounting requirements. Thus this finding does not establish
unauthorized provider execution. It violates the saved plan's requirement that
public descriptors, schemas and capabilities match actual registered adapters,
and can make configuration acceptance and UI notices misleading.

Recommended correction: always derive the public runtime collection from the
registry (including reserved unavailable custom profile). Inject actual test
adapters when tests need additional runtime profiles. If metadata-only design
profiles are deliberately retained, mark them unavailable, keep them distinct,
and prohibit overriding registered adapter metadata. Add a regression that
passes conflicting metadata and checks `/api/agent-catalog` still reports the
registered version/schema/capabilities exactly.

The lead remediated catalog construction: registered adapter descriptors always
win; additional metadata profiles are forced unavailable and lose adapter version
and capability claims. The unavailable custom design profile remains editable
for backward compatibility. An independent conflicting-version/schema/capability
probe verifies exact registered demo discovery, retained custom profile and
metadata-only unavailability. Finding **resolved**.

## Verified boundaries

- Empty registry exposes only unavailable custom configuration; injected adapters
  expose their actual IDs, versions, schemas and capabilities absent overrides.
- Metadata alone cannot authorize execution; missing adapters fail before writes.
- Stored immutable pins, configuration schema/custom validation, persistence and
  workspace support are checked before execution persistence/provider creation.
- Engine rejects tool execution and token/cost accounting configurations that
  cannot be enforced, regardless of claimed usage support.
- Async availability/authentication precede provider creation and execution
  persistence. Hung availability returns a bounded preflight timeout with zero
  runs, sessions, turns, jobs, events or provider mappings. Thrown authentication
  errors do not reflect credential-bearing exception text to the HTTP caller.
- Public credentials/workspaces are projected to safe ID/label/provider or
  ID/name metadata. Provider session IDs persist as intended for local inspection;
  no credential values are introduced by these session fields.
- Shared browser-facing runtime imports use metadata only. The package root
  exports metadata; backend registry/adapters require explicit subpaths. No
  provider SDK exists in the browser import surface reviewed.
- Runtime capability notice distinguishes streaming, cancellation, persistence and
  unavailable usage, while demo labels remain explicitly simulated. Existing run
  response parsing retains SWARM-010 session/turn/task/event fields; new runtime
  bindings are additive. The browser scenario checks run launch, completion,
  result/provider-session metadata and reload stability.

## Evidence

Added `apps/server/tests/review-runtime-011-probes.test.ts` with three independent
SQLite/HTTP probes for hanging prerequisite timeout and credential-bearing thrown
authentication failure, plus conflicting catalog override isolation. Together with existing framework API tests:

`node node_modules/vitest/vitest.mjs run apps/server/tests/review-runtime-011-probes.test.ts apps/server/tests/runtime-framework-api.test.ts`

Result: **14 tests passed, 2 files, 2.09 seconds** (Node24.22.3). Probe-file ESLint
passed and Prettier formatting was applied. No production provider call or browser
verification is claimed. API/UI scoped acceptance is complete. Overall milestone acceptance still requires
the lead's complete build/type/lint/unit/browser gates and other independent reviews.
