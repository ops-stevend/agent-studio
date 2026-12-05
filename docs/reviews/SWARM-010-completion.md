# SWARM-010 completion report

Status: implemented and independently accepted; merged in PR#11 with passing CI.

## Implementation

Strict bounded structured actions drive generic task delegation and review. The
engine supplies authoritative identities, task associations and verdicts. Legal
task transitions and repository invariants protect requester/assignee authority,
revision increments, artifact references and parent/run boundaries.

Durable inboxes retain acceptance order, task/correlation associations, assigned
turn and processing state. Only successful fenced commits or validated operator
reconciliation process messages. Nonactivating sends remain readable for later
legitimate turns. Failed result effects roll back together while a separate
immutable rejection audit survives. Exact communication approvals use durable
internal continuations without model replay; reservations, expiry, cancellation,
recovery and pause/resume remain bounded and observable.

The demo runtime accepts these actual structured contracts. REST inspection and
the basic execution page show persisted tasks, message history, inboxes and
rejections, including pagination. No domain-specific roles were added.

Major files: domain `orchestration-actions.ts`, `lifecycle.ts`, `runtime-executor.ts`;
database migration0002, `queue.ts`, `runtime.ts`, `schema.ts`; engine
`collaboration-actions.ts`, `execution-engine.ts`, `checkpoint.ts`; runtime demo
metadata/executor; server/shared `run-api.ts`; web `RunWorkspace.tsx`.

See [ADR0010](../adr/0010-durable-collaboration.md) and
[collaboration guide](../AGENT_COLLABORATION.md) for contracts and behavior.

## Independent review

- [Engine](SWARM-010-engine-review.md): accepted after fixing E010-01 task-bound
  typed defaults and E010-02 missing rejection audit for invalid task transitions.
  Both unchanged independent probes now pass; 95 engine tests independently pass.
- [Database/domain](SWARM-010-database-domain-review.md): accepted; 56 tests in
  the reviewed command, including three independently authored storage probes.
- [API/UI/demo](SWARM-010-integration-review.md): accepted; 19 focused tests.

Defaults materialize only into the exact task/correlation of a fresh authorized
trigger; unrelated arrivals cannot fill a bundle. Lifecycle prevalidation produces
a durable rejection without hiding infrastructure failures. Initial failing probes
and remediation evidence remain in the reports.

## Verification

- `pnpm typecheck`: passed across all packages/apps and tooling.
- `pnpm test`: **369 tests passed in 44 files**, 27.62 seconds.
- `pnpm lint`: passed.
- `pnpm build`: passed. Main chunk503.13kB raw (155.92kB gzip) produces the
  standard500kB warning; existing dependency directive warning remains. No warning
  thresholds were raised or suppressed. Lazy execution page9.29kB raw.
- `pnpm exec playwright test --workers=1`: **20 tests passed**, 1.6 minutes,
  including actual published collaboration and prior execution/design regressions.
- Implementation checkpoint `15e53f017eebd6d770d8186775e52c08a11b8015` pushed;
  final7743dc6CI47486285396/47486266397 passed; PR#11 merged as e56580f63715821865dac774e3a946b8c5f4bf6a.

## Acceptance traceability

| Required criterion                           | Evidence                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------- |
| Authorized exchange between arbitrary agents | Published demo API five-turn loop and generic engine fixtures                         |
| Unauthorized sends rejected and audited      | Atomic rollback/audit probes, actual API rejection history                            |
| Sender impersonation prevented               | Strict action fields plus engine-derived sender and cross-run probes                  |
| Durable delegation/review                    | Persisted task states, exact authority and revision findings; fresh-engine recovery   |
| Autonomous implementation/review/fix loop    | Deterministic arbitrary-role delegate → submit → revise → resubmit → accept           |
| Review limits escalate or fail               | Exact zero/one/two revision-cap tests and persisted failure verdict                   |
| Restart retains inbox and history            | Cross-connection/reopen storage probes, interrupted-turn retention and reconciliation |
| Messages activate only when configured       | Nonactivating FIFO tests and later authorized task-specific manual activation         |

All SWARM-010 acceptance criteria pass local verification and independent review.
GitHub CI/merge remain delivery gates.

## Limitations and next specification

Agent executions remain explicitly deterministic simulations. No live providers
or mocked SDK integration claims are made. Artifacts must already exist and be
authorized; actions do not create files or externally send correspondence. Generic
human requests review information, not executable tool/workspace authority.
Unresolved policy approval fails closed. Full task boards, live graph/SSE and
broader operational controls remain their later milestones.

The basic page shows bounded initial tasks/session/approval projections; task and
message inspection APIs are paginated, with load-more controls for message/inbox/
rejection history. Large-history performance is not certified. Existing local API
trust boundaries apply; this is a single-user host, not multi-tenant isolation.

Next: SWARM-011 runtime adapter framework, preserving these validated action and
execution boundaries.

Lead inspected the actual browser screenshot:
[persisted collaboration](assets/swarm-010-collaboration.png). The basic UI
accurately labels simulated execution and shows actual stored task/message/inbox
records; full task-board visualization remains SWARM-017.
