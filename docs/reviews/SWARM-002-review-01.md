# SWARM-002 independent implementation review

Specification: `docs/specs/SWARM-002-domain-model.md`.
Review date: 2026-11-28.
Verdict: **ACCEPTED**. All reproduced source findings are resolved, and the final
domain documentation and ADR accurately describe the implementation boundaries.

## Scope and method

Read AGENTS.md, SWARM-000, SWARM-002, the current architecture, data model,
execution semantics and implementation status, and every domain source/test file.
Reviewed provider-independent arbitrary roles, ports/defaults/contracts, separate
directional data and communication edges, draft/published identities, execution
identities, lifecycle rejection, versioned serialization and frozen snapshots.
Read the final DATA_MODEL, ADR0002, domain README, root README, architecture,
testing and execution-semantics updates after integration. They distinguish the
implemented contracts from future persistence, policy, providers and execution.
The status handoff remains for the lead to finalize after overall verification.

Persistence uniqueness, authenticated identities, resolved cross-entity graph
validation, delivery policy and engine scheduling remain later milestone scope.
This review does not treat those planned services as implemented.

## Independent verification

Used Node 24.22.3 and pnpm 12.23.0 from the provisioned temporary toolchain.

- `pnpm --filter @swarm-studio/domain typecheck`: passed, including test types.
- `pnpm test -- packages/domain/tests`: final rerun passed 67 tests across six files; the
  root command also ran existing foundation tests.
- Executed direct probes against actual TypeScript sources using `node --import
tsx --input-type=module`; findings below record their concrete results.
- No browser tests were necessary for these domain-only changes.

## Findings and remediation handoff

### SWARM-002-R01 — sparse arrays bypass JSON traversal bounds

Severity: **Major**. Status: **RESOLVED**.

`checkJsonBounds` traverses only own keys and skips an array's `length` without
checking that every indexed element exists. Sparse arrays can therefore evade
the 20,000-value budget. JSON.stringify subsequently expands holes into nulls
before checking actual serialized size, potentially allocating an enormous
string. Reject sparse arrays and non-index array properties, and check array
length before traversal/stringification. Regression evidence should use a small
sparse array and a safely created oversized sparse length without stringifying it.

The lead now checks array length, dense canonical indices and ordinary array
prototypes before traversal. Follow-up review also found that inherited toJSON
on a custom array prototype could execute during bounds checking. This is now
rejected: the final direct probe reports one diagnostic and zero toJSON calls.
Sparse, oversized sparse, and extra-property arrays have regression coverage.

### SWARM-002-R02 — successful serialization can emit unreadable entities

Severity: **Major**. Status: **RESOLVED**.

The serializer bounds its input before schema parsing, but schema defaults expand
the parsed object. A minimal draft agent with 2,500 input ports, each containing
only id/name/direction/schema:true, passes raw bounds and serializes successfully
to 353,709 characters. Immediately deserializing that result rejects it with
`Expected finite plain JSON within depth 64, 20,000 values, and configured size
limits`. The expanded defaults exceed the value budget. Envelope nesting also
counts toward the reader's depth/value budgets. Successful serialization must
validate the complete emitted envelope against the same budgets as the reader.
Apply the guarantee to entity and run-snapshot serialization.

The lead now checks parsed entities, parsed snapshots and complete serialization
envelopes after defaults expand. Independent rerun confirms the 2,500-port probe
rejects serialization before emitting unreadable output. A regression covers
this compact-input/default-expansion boundary; ordinary round trips still pass.

### SWARM-002-R03 — asynchronous Ajv schemas bypass validation

Severity: **Critical**. Status: **RESOLVED**.

`validateJsonSchema({$async:true,type:'string'})` returns no diagnostics.
`validatePayload` then treats Ajv's returned Promise as a truthy valid result:
`validatePayload({$async:true,type:'string'},42)` incorrectly returns `[]`.
The rejected Promise also produces an unhandled `ValidationError`, terminating
Node under its normal unhandled-rejection behavior. The direct probe installed
an unhandled-rejection listener to observe this safely. Reject asynchronous
schema compilation before any validator invocation; inspect nested schema-bearing
locations without confusing examples/defaults with schema declarations. Test both
top-level and nested asynchronous declarations and legitimate example data.

The lead rejects `$async` at schema-bearing locations and independently checks
compiled validators for the async marker before caching or invocation. Top-level
and nested async tests pass. Independent rerun now returns a diagnostic for the
invalid payload without invoking an asynchronous validator. An intermediate type
error on the Ajv marker check was corrected and strict typecheck passes.

## Acceptance assessment

The required entities and distinct design/runtime layers exist. Engineering,
research and email fixtures use identical abstractions. Published version
references, strict unions, configurable schemas/defaults, correlation/causation
identifiers and cross-run message rejection are represented. Run snapshots clone
and deeply freeze referenced published definitions and restrict overrides.
Lifecycle tables enumerate legal run/session/turn transitions and helpers reject
illegal transitions. The exported lifecycle matrices and their transition arrays
are now frozen at runtime so callers cannot mutate transition authorization.

All SWARM-002 acceptance criteria are met and no remediation remains. Final
documentation describes version/reference relationships, local validation versus
future resolved authorization, trusted boundary APIs, synchronous contracts and
regex CPU limitations, and immutable snapshots accurately. The lead may record
overall acceptance after its root lint/type/test/build checks complete, then
finish the authorized GitHub workflow and proceed to SWARM-003. This review does
not claim persistence, authoritative policy, providers, or orchestration are live.
