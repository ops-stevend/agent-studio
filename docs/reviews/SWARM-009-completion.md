# SWARM-009 completion report

Status: implemented and independently accepted; merged in PR#10 with passing CI.

## Implementation and decisions

- Fenced durable SQLite jobs enforce global/per-run concurrency, session FIFO,
  heartbeats, fair persisted dispatch, bounded retries and cancellation.
- Immutable full graph snapshots and revisioned correlation-aware checkpoints
  preserve input consumption, activation decisions and routing across restart.
- Deterministic control execution supports branching, transforms, correlated
  joins with deadlines, approvals, terminal outcomes and bounded feedback.
- Runtime results and messages are validated before transactional persistence and
  routing. Duplicate processing cannot create duplicate logical message delivery.
- Recovery distinguishes replayable demo work from uncertain external outcomes;
  explicit reconciliation records established results without rerunning an action.
- A labeled simulated demo runtime, authoritative Fastify run entry, REST run
  snapshots and basic polling execution UI provide a credential-free workflow.

See [ADR0009](../adr/0009-durable-execution.md) and
[execution guide](../EXECUTING_SWARMS.md) for exact semantics and API operations.
Main implementation files are database `queue.ts`, `execution-store.ts`, migration
0001; engine `execution-engine.ts`, `checkpoint.ts`, `demo-runtime.ts`; server
`run-api.ts` and `app.ts`; shared `run-api.ts`; web `RunWorkspace.tsx`.

## Independent review

- [Engine review](SWARM-009-engine-review.md): accepted after fixing repeat
  recovery, missing required dormant work, and unselected router branches.
- [API review](SWARM-009-api-review.md): accepted after adding periodic stale
  lease recovery for leases still valid at startup.
- [Database review](SWARM-009-database-review.md): accepted after replacing
  locale collation with a total key order for Unicode-safe idempotency.
- Browser inspection found an ambiguous textarea label; an explicit `htmlFor`/ID
  association fixes the form while retaining strict browser checks.

## Verification

- Repository type checking: `pnpm typecheck` passed.
- Repository lint and formatting: passed after final changes.
- Production build: `pnpm build` passed, with the existing dependency directive warning.
  Initial shell 497.17 kB raw; lazy run page 5.25 kB raw.
- Focused engine verification: 61 tests passed; independent engine rerun 30 passed.
- Independent database verification: 37 passed; final durability suite 12 passed.
- API integration: 7 passed, including actual background demo execution and
  restart before a prior lease expired.
- Full unit/integration: `pnpm exec vitest run` passed **314 tests in 39 files**,
  32.74 seconds. Initial full run caught the prior catalog-size expectation; the
  regression now asserts both unavailable custom and available simulated profiles.
- Chromium: `pnpm exec playwright test --workers=1` passed **19 tests**, 1.9 minutes.
  The new run workflow and existing 50-node editor test both passed.
- GitHub [PR #10](https://github.com/ops-stevend/agent-studio/pull/10): final checkpoint
  CI runs 47442870101/47442861818 passed; merge b6a4e303a3848b23e84e2ba0b492e41f372d4cd5. Initial implementation CI failed the old catalog-size test;
  the corrected contract test and complete local suite now pass.

## Acceptance criteria

All SWARM-009 acceptance criteria pass local verification and independent review.
GitHub CI/merge remain delivery gates, not evidence of live provider integration.

| Criterion                     | Evidence                                                                    |
| ----------------------------- | --------------------------------------------------------------------------- |
| Multi-node execution          | Engine pipeline test; API and browser demo workflows                        |
| Independent parallel nodes    | Peak-concurrency test; database claim exclusions                            |
| Conditional and join controls | Router/transform/join tests; interleaved correlations and partial deadlines |
| Bounded cycles                | Three-iteration feedback-to-End test and limit exhaustion                   |
| Restart recovery              | SQLite close/reopen; stale lease classification; periodic worker regression |
| Logical message deduplication | Duplicate-worker fencing and one persisted delivery test                    |
| Pause/resume/cancel           | In-flight engine tests, API tests, browser manual wait controls             |
| Infinite-loop termination     | Activation/turn/duration limits produce failure                             |
| Stalls never imply success    | Missing public input, deadlock and unselected-branch review regressions     |

## Limits and next specification

All agent executions in this milestone are deterministic simulations. There are
no live provider calls or mocked SDK integration claims. Tools, credential/
workspace access, usage-dependent token/monetary caps and message approval
execution remain unavailable and fail closed. Full task delegation follows in
SWARM-010, adapter framework in SWARM-011, providers in SWARM-012/013, and full
Mission Control/SSE in SWARM-017.

The basic execution page and detail endpoint expose bounded initial history
pages; the event/history REST interfaces are paginated. Large-history performance
is not certified here. Duration includes pauses, waits and downtime. External
side effects are never promised exactly once. The stored Settings concurrency
preference is labeled reserved; the current worker uses its documented server
environment setting.

Browser screenshot: [persisted simulated execution](assets/swarm-009-execution.png),
inspected by the lead. Outputs, recorded turns and event data come from SQLite;
the page is a basic operational surface rather than the full SWARM-017 dashboard.
