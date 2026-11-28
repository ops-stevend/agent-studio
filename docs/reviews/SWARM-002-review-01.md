# SWARM-002 independent implementation review

Specification: `docs/specs/SWARM-002-domain-model.md`.
Review date: 2026-11-28.
Verdict: **REMEDIATION IN PROGRESS** pending the three reproduced findings below.

## Scope and method

Read AGENTS.md, SWARM-000, SWARM-002, the current architecture, data model,
execution semantics and implementation status, and every domain source/test file.
Reviewed provider-independent arbitrary roles, ports/defaults/contracts, separate
directional data and communication edges, draft/published identities, execution
identities, lifecycle rejection, versioned serialization and frozen snapshots.
Root documentation updates were still in progress during the initial source
review; transient status statements are not source findings.

Persistence uniqueness, authenticated identities, resolved cross-entity graph
validation, delivery policy and engine scheduling remain later milestone scope.
This review does not treat those planned services as implemented.

## Independent verification

Used Node 24.22.3 and pnpm 12.23.0 from the provisioned temporary toolchain.

- `pnpm --filter @swarm-studio/domain typecheck`: passed, including test types.
- `pnpm test -- packages/domain/tests`: passed 65 tests across six files; the
  root command also ran existing foundation tests.
- Executed direct probes against actual TypeScript sources using `node --import
tsx --input-type=module`; findings below record their concrete results.
- No browser tests were necessary for these domain-only changes.

## Findings and remediation handoff

### SWARM-002-R01 — sparse arrays bypass JSON traversal bounds

Severity: **Major**. Status: **OPEN; lead implementing remediation**.

`checkJsonBounds` traverses only own keys and skips an array's `length` without
checking that every indexed element exists. Sparse arrays can therefore evade
the 20,000-value budget. JSON.stringify subsequently expands holes into nulls
before checking actual serialized size, potentially allocating an enormous
string. Reject sparse arrays and non-index array properties, and check array
length before traversal/stringification. Regression evidence should use a small
sparse array and a safely created oversized sparse length without stringifying it.

### SWARM-002-R02 — successful serialization can emit unreadable entities

Severity: **Major**. Status: **OPEN; lead implementing remediation**.

The serializer bounds its input before schema parsing, but schema defaults expand
the parsed object. A minimal draft agent with 2,500 input ports, each containing
only id/name/direction/schema:true, passes raw bounds and serializes successfully
to 353,709 characters. Immediately deserializing that result rejects it with
`Expected finite plain JSON within depth 64, 20,000 values, and configured size
limits`. The expanded defaults exceed the value budget. Envelope nesting also
counts toward the reader's depth/value budgets. Successful serialization must
validate the complete emitted envelope against the same budgets as the reader.
Apply the guarantee to entity and run-snapshot serialization.

### SWARM-002-R03 — asynchronous Ajv schemas bypass validation

Severity: **Critical**. Status: **OPEN; lead implementing remediation**.

`validateJsonSchema({$async:true,type:'string'})` returns no diagnostics.
`validatePayload` then treats Ajv's returned Promise as a truthy valid result:
`validatePayload({$async:true,type:'string'},42)` incorrectly returns `[]`.
The rejected Promise also produces an unhandled `ValidationError`, terminating
Node under its normal unhandled-rejection behavior. The direct probe installed
an unhandled-rejection listener to observe this safely. Reject asynchronous
schema compilation before any validator invocation; inspect nested schema-bearing
locations without confusing examples/defaults with schema declarations. Test both
top-level and nested asynchronous declarations and legitimate example data.

## Preliminary acceptance assessment

The required entities and distinct design/runtime layers exist. Engineering,
research and email fixtures use identical abstractions. Published version
references, strict unions, configurable schemas/defaults, correlation/causation
identifiers and cross-run message rejection are represented. Run snapshots clone
and deeply freeze referenced published definitions and restrict overrides.
Lifecycle tables enumerate legal run/session/turn transitions and helpers reject
illegal transitions. The lead is also freezing the exported lifecycle matrices
at runtime so callers cannot mutate transition authorization.

Final acceptance requires resolving the findings, rerunning the relevant checks,
and inspecting the completed domain/ADR/status documentation. No acceptance
statement is made yet.
