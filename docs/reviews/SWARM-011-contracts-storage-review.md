# SWARM-011 contracts, registry and storage review

Verdict: **ACCEPTED for the inspected delegated scope**, subject to final integration
gates. The lead performed this review after the assigned subagent's usage limit
interrupted its final review. This is not a completed third subagent review.

## Scope and independence

Inspected the delegated domain runtime contracts/errors/metadata, provider-session
repository and migration0003, non-completing lease effects, runtime registry,
demo adapter and shared contract tests. The lead did not implement these subsystems,
apart from the small optional reasoning-schema projection and package-export wiring.
Those glue changes are covered by tests rather than claimed independently reviewed.
The lead's engine/server integration is separately covered by the completed
[host](SWARM-011-host-review.md) and
[API/UI](SWARM-011-integration-review.md) independent reviews.

## Findings and verification

The interrupted subagent identified mutable method references after capability
registration. The runtime implementation agent corrected this: required/optional
method references, including absent optional methods, now have immutable own
descriptors. Metadata and identity are also pinned. Stateful adapter internals are
preserved. Tests cover reassignment/deletion/prototype changes, repeated registration
and cancellation. No open finding remains from that observation.

Provider IDs retain immutable run/session/runtime/version ownership across expiry,
replacement and restart. Binding/version writes use immediate transactions and
withLease fencing; Promise callbacks roll back. Generic session updates cannot
change provider references/version. Migration and SQL guards preserve ownership
history and block unowned references/deletion/clearing. Legacy references remain
visible with unknown versions rather than silently resuming a guessed adapter.

The registry compiles bounded schemas and checks full identity/capability/method
agreement. Browser-safe metadata exports do not import executable adapters or SDKs.
The demo follows the full lifecycle contract while declaring unsupported persistent
sessions/usage honestly. A controlled persistent fixture exercises actual retained
fixture state and exact resumption. Structured result/event/usage schemas retain
unknown metrics as unavailable and reject malformed data.

Targeted review command:

```sh
pnpm exec vitest run packages/database/tests/provider-sessions.test.ts packages/domain/tests/runtime-contracts.test.ts packages/runtimes/tests/adapter-contract.test.ts
```

Final command results are recorded in the milestone completion report. Earlier
implementation evidence: 78 domain tests, 56 database tests, and shared runtime
contract/registry tests passed. The separate host review independently passed 117
engine tests after its two remediations; the API review passed 14 tests.

## Limits

No live SDK/provider integration is present or implied. This review does not claim
an unavailable subagent completed its work, certify large-history performance, or
promise exactly-once external effects. Final lint/types/full tests/build/browser/CI
remain lead delivery gates.
