# SWARM-011 independent host/lifecycle review

Review date: 2026-12-05. Scope: engine lifecycle integration, runtime/domain
contracts and registry, provider-session repository composition, and existing
SWARM-009/010 engine behavior. Read-only production review; only the independent
probe test and this report were authored by this reviewer. No SDK, live provider,
shared build, or browser verification was performed.

## Verdict

Accepted for the reviewed engine/host scope after independent remediation
verification. H011-01, H011-02 and the adapter-upgrade regression test are resolved. The design preserves the existing authority boundaries:
stream events are informational, bindings and observations are lease-fenced,
provider ownership/version are checked before execution, persistent sessions do
not silently reset, and action/output authorization remains in the deterministic
transactional commit path. These observations do not establish final acceptance.

## Findings

### H011-01 — P2: streamed malformed results lose valid usage accounting

Location: `packages/engine/src/runtime-turn.ts:193` and `:217`.

The streaming path parses the entire terminal candidate through
`RuntimeExecutionEventSchema` before extracting usage. Its nested full result
schema rejects malformed actions immediately. The nonstreaming path separately
validates and persists usage before rejecting malformed actions. Consequently the
same completed provider work records actual token usage in one execution mode
and silently loses it in the other. Rejection should prevent orchestration
effects without erasing independently validated known usage.

Independent regression: `packages/engine/tests/review-011-probes.test.ts` supplies
identical valid actual usage and a forged unknown action through both paths.
Nonstreaming passes; streaming fails with zero persisted usage records instead
of one. Retain bounded validation, capability checks and the lease fence when
extracting accounting before full terminal validation. A streamed usage event
alone is currently journaled rather than normalized into a usage record; avoid
inventing aggregation semantics or double counting when fixing terminal usage.

### H011-02 — P2: host deadlines normalize as cancellation

Location: `packages/engine/src/execution-engine.ts:719` and `:764`.

The deadline callback aborts the same controller used for caller cancellation.
The rejection always constructs `execution.aborted`; category inference therefore
returns `cancelled`. A provider session creation exceeding the agent duration
limit persists that cancellation code, despite the failure contract explicitly
distinguishing timeouts. Preserve the abort cause and normalize an actual deadline
with the timeout category and an identifiable timeout code. Keep uncertain
outcomes interrupted rather than retried.

Independent regression: the deadline probe holds `createSession` open and advances
fake timers beyond the 10 ms execution limit. Work is bounded correctly, but
`run.failure.code` is `execution.aborted`, failing the timeout expectation.

### Verification blocker: registered adapter version test mutates frozen identity

Location: `packages/engine/tests/runtime-adapters-011.test.ts:280`.

Registry identity pinning now makes `version` read-only. The adapter-upgrade test
mutates that registered object and throws TypeError before testing the durable
version fence. Construct a fresh upgraded adapter and metadata for the restarted
engine. This is a test integration regression, not evidence that version fencing
itself fails.

## Evidence

- Independent probes command: `pnpm exec vitest run packages/engine/tests/review-011-probes.test.ts`:
  1 passed, 2 failed, reproducing H011-01/H011-02.
- Selected existing regression command: `pnpm exec vitest run packages/engine/tests/execution-engine.test.ts packages/engine/tests/runtime-adapters-011.test.ts packages/engine/tests/collaboration.test.ts packages/engine/tests/demo-runtime.test.ts`:
  51 passed, 1 failed across the three matching files; the collaboration filename
  in this invocation did not exist. Failure was the frozen-version test above.
- Independent SWARM-009/010 regression command: `pnpm exec vitest run packages/engine/tests/collaboration-010.test.ts packages/engine/tests/review-009-probes.test.ts packages/engine/tests/review-010-probes.test.ts`: 36 passed across 3 files.
- Existing source tests cover exact provider/session/version resume after SQLite
  reopen; stateless create/dispose isolation; config/auth/availability and
  persistence rejection; missing/expired provider state; cross-run provider ID
  rejection; invalid output ports/payload/action authority/session ID; informational
  streams; usage and diagnostic persistence; late creation/cancelled stream fences.
- Code inspection confirms the timeout race surrounds availability,
  authentication, creation/resumption, execution/stream iteration, usage retrieval,
  and stateless disposal. Late asynchronous continuations check cancellation
  before binding/observations and durable effects check lease ownership.
- Existing uncertain-outcome and bounded retry rules remain intact. Provider
  failures retain safe normalized errors; raw unexpected exceptions become generic
  provider failures. Disposal failure preserves active mapping and emits a fenced
  warning rather than claiming closure.

## Remediation verification

The initial findings above retain their original reproduction evidence. Following
root remediation, independent inspection confirmed:

- H011-01 resolved: bounded terminal stream candidates pass independently valid
  usage through the same capability-checked, lease-fenced capture function as
  nonstream results, before complete result/action validation. A per-attempt guard
  prevents duplicate accounting when the terminal result is subsequently parsed.
  Full final validation and deterministic commit authorization remain required.
- H011-02 resolved: deadline expiry is tracked separately, normalizes to
  `runtime.timeout` / `timeout`, and preserves the runtime replay-safety outcome.
  The catch path also normalizes a cancellation error that wins the deadline race.
- Upgrade test resolved: restart uses a fresh adapter object and matching 2.0.0
  metadata, exercising the persisted version fence without mutating pinned identity.

Independent rerun of the unchanged three review probes plus the lifecycle test
file: **22 passed across 2 files**, 2.38 s. Independent rerun of all engine test
files: **117 passed across 9 files**, 9.29 s. These runs used existing built
workspace packages; no shared builds, SDK/live provider calls, or browser tests
were performed by this reviewer. Host scope is accepted; overall milestone
acceptance still requires the lead's remaining verification and review gates.
