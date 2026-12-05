# SWARM-011 completion report

Status: implementation and review complete; final whole-suite/browser/CI gates
pending. This milestone is not yet counted accepted in project status.

## Implementation and decisions

The provider-independent adapter contract covers identity/version, configuration,
availability/authentication, session lifecycle, optional resumption/streaming/
cancellation/usage, structured results and normalized failures. Invocation retains
all collaboration context and adds authoritative limits, tools, destinations,
workspace and owned provider session. The deterministic demo implements this same
contract; controlled persistent fixtures exercise real retained fixture state.

The registry validates and pins identity, capabilities, schemas and method
references. Executable public catalog entries come from actual registered adapters;
extra configuration profiles cannot override them or claim execution. Browser-safe
metadata and backend adapters have separate package exports. Demo/error engine
exports remain compatibility shims; bare executor fixtures use an explicit test
helper instead of production fallback.

SQLite pins adapter versions and immutable provider-ID ownership/history. A
non-completing lease transaction fences lifecycle bindings, observations and usage.
Stateless turns isolate/dispose context; persistent turns resume their exact
versioned mapping. Expired/unknown mappings never silently reset. Full lifecycle
deadlines and native cancellation are distinct from host fencing, and cancellation
exceptions cannot escape the event dispatcher. Safe usage survives rejected final
actions; streams never authorize effects before final validation.

Main files: domain runtime contracts/metadata/error/executor; database
`provider-sessions.ts`, `queue.ts`, migration0003; runtimes metadata/registry/demo/
adapter entry points; engine `runtime-turn.ts` and execution integration; server
registry/catalog/preflight; shared metadata imports and Agent Builder notices.
See [ADR0011](../adr/0011-runtime-adapters.md) and
[adapter guide](../RUNTIME_ADAPTERS.md).

## Reviews and remediation

- [Independent host review](SWARM-011-host-review.md): accepted after fixing
  streamed malformed-result usage loss and timeout/cancellation classification.
  Unchanged independent probes pass; 117 engine tests independently passed.
- [Independent API/UI review](SWARM-011-integration-review.md): accepted after
  preventing catalog metadata from overriding registered adapter truth; 14 API
  tests passed, including safe preflight failure and no-write cases.
- [Delegated contracts/storage lead review](SWARM-011-contracts-storage-review.md):
  inspected and accepted within its documented scope. The assigned subagent hit
  its usage limit before a final verdict; no completed third subagent review is
  claimed. Method-reference pinning was corrected by the runtime implementer.
  Lead targeted command passed 26 tests across three files.

Old controlled fixtures were migrated to asynchronous entry barriers and fresh
unregistered adapter instances where needed. Existing behavioral assertions and
timeouts remain intact. A later synchronous native-cancel exception regression
also passes, without changing cancellation guarantees.

## Verification

- `pnpm typecheck`: passed.
- `pnpm lint`: passed before final documentation; final check pending.
- `pnpm test`: 431 tests in51files passed before the additional cancellation
  exception test; final complete rerun pending. Targeted lifecycle/host probes
  including that regression:23passed.
- `pnpm build`: passed; current standard500kB chunk warning (503.13kB main,
  155.91kB gzip) and existing dependency directive warning remain unsuppressed.
- Complete browser suite and new runtime workflow: pending.
- Source/evidence checkpoint, GitHub CI and merge: pending.

## Acceptance traceability

| Criterion                                          | Evidence                                                                                |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Engine uses provider-independent runtime interface | Full RuntimeAdapter integration; SDK-free engine and compatibility fixture migration    |
| Registration/discovery                             | Registry identity/schema/capability/method and injected non-demo catalog tests          |
| Capability-driven configuration                    | Actual adapter metadata/version/capability notices and reasoning schema projection      |
| Shared demo contract suite                         | Same lifecycle suite against demo and controlled persistent adapter                     |
| Unsupported capabilities surfaced                  | Config, auth, persistence, workspace and usage budget rejection tests                   |
| Durable sessions and execution                     | SQLite reopen, exact mapping/version/history, expiry/cross-run and stale-lease probes   |
| Invalid results cannot bypass validation           | Malformed ports/actions/metadata/provider IDs, stream withholding, rollback/audit tests |

Final integration gates above remain before project acceptance is counted.

## Limits and next milestone

No provider SDK or live model call is present. Demo is simulated; persistent
provider behavior is verified with controlled fixtures. Workspace/tool execution
and hard usage-dependent budget enforcement remain gated. Native cancellation
does not guarantee a remote provider stops, orphan contexts can remain after an
interrupted create, and unconfirmed disposal retains honest status/diagnostics.
Legacy references without adapter versions remain visible and cannot be resumed
by guessing. No arbitrary external UI conversation import or exactly-once external
side effect claim is made.

Next: SWARM-012 OpenAI Responses runtime, with official API verification and
separate mocked versus authorized live integration evidence.
