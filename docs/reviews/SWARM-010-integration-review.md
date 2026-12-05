# SWARM-010 independent API, UI and demo integration review

Verdict: **ACCEPTED for the reviewed integration scope** (2026-12-04).
No new major or minor correctness findings. Overall milestone acceptance still
requires the separately tracked engine findings, full checks and browser evidence.

## Scope

Read AGENTS, master instructions, SWARM-010 specification/plan/status,
architecture/execution/security/testing guidance, ADR0010 and the collaboration
usage guide. Inspected server run routes and application worker wiring, shared
run contracts, RunWorkspace, demo metadata/parser/executor, structured action
contracts, task context construction, queue pagination and collaboration API and
browser test sources. This reviewer made no implementation changes and did not
run shared builds or browsers.

## Findings and evidence

- New inspection routes first require the run. Inbox and filtered message reads
  validate that the selected persisted session belongs to that run. Repository
  reads retain run predicates; cursor contents cannot widen the selected run.
  Message cursor timestamps and IDs must appear together. Query objects reject
  unknown properties and bound page sizes/cursor lengths. Responses disable
  caching. Validation/conflict/not-found errors have stable redacted responses;
  unexpected engine error contents are not reflected to callers.
- Task/message/inbox/rejection response schemas match the repository projections.
  Message history uses timestamp/ID pagination; inbox uses durable acceptance
  sequence. The UI offers further pages for messages, inboxes and rejections,
  and updates selected-session queries when switching sessions or runs. Errors
  are surfaced alongside the relevant projection. Task detail includes durable
  requirements, acceptance criteria, findings, identities, revision and verdict.
- Structured action JSON Schema is generated from the same strict discriminated
  union used by the bounded actual parser. The demo config carries that schema,
  also validates at invocation, and selects steps from durable turn sequence.
  Engine runtime context supplies the immutable persisted current task and
  engine-owned inbox associations. Actions omit authoritative sender/run/session,
  revision/verdict and approval fields; task omission resolves activation context.
- The page, runtime catalog, executor comments and usage guide consistently label
  provider execution as simulated. No tools, network work, source verification
  or live provider integration are represented as implemented. The documented
  no-port custom-role review loop corresponds to the passing real REST/SQLite
  worker integration test.
- Existing approval controls display the proposed persisted operation and submit
  its exact fingerprint. Server decision parsing is strict and supplies the local
  user identity. Approval authorization remains engine-owned. Existing SWARM-009
  pinned-definition, input validation, controls, worker and recovery tests pass.

## Verification

Executed without rebuilding shared packages, using Node24.22.3/pnpm12.23.0:

```sh
pnpm exec vitest run apps/server/tests/run-api.test.ts apps/server/tests/collaboration-api.test.ts packages/engine/tests/demo-runtime.test.ts packages/runtimes/tests/demo-metadata.test.ts
```

Result: **4 files passed; 19 tests passed**. Coverage includes actual publication
and start through REST, deterministic five-turn delegation/revision/acceptance,
processed inbox history and pagination, cross-run session denial, malformed query
rejection, denied message audit, worker recovery, SWARM-009 run controls, invalid
configuration rejection, schema/parser agreement, isolated inert JSON and demo
cancellation/failure behavior. This is deterministic execution and real local
persistence, not a live AI or mocked SDK test.

## Limits

The UI intentionally provides bounded first-page run/detail projections: first
50 saved runs and first 200 tasks/turns/events/sessions/approvals. It discloses
run/task/event truncation and directs longer histories to REST. A complete task
board, full session/approval pagination, live graph and SSE remain SWARM-017;
these existing minimal-operation limits do not establish large-run usability.
Browser behavior, screenshot inspection, complete test/type/lint/build checks,
on-disk restart and adversarial engine interleavings were not independently
rerun here. The separate engine review's typed-default readiness and lifecycle
rejection-audit findings remain its own acceptance responsibility; they are not
superseded by this integration verdict.
