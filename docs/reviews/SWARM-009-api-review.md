# SWARM-009 API and application integration review

Verdict: **ACCEPTED for this bounded integration scope after remediation of
SW009-API-R1**. Whole-milestone acceptance additionally requires the separate
engine/database review and the lead's final checks and browser evidence.

## Independence and scope

This reviewer implemented the demo executor and test fixtures, but did not author
or modify the reviewed production run API, worker integration or run UI. Reviewed
`apps/server/src/run-api.ts`, `app.ts`, `config.ts`, shared run contracts,
`RunWorkspace.tsx`, the published Studio launcher, API client error handling, and
the engine methods called by those boundaries. The reviewer added a regression
in the existing server test file at the lead's explicit request. No production
sources were edited during review.

## SW009-API-R1 — Major — leases expiring after restart never recovered

- Original locations: `apps/server/src/app.ts:104–115` and
  `packages/engine/src/execution-engine.ts:285–320`.
- Evidence: startup invoked `engine.recover()` once. Recovery classifies only
  already-expired leases. Subsequent worker ticks performed maintenance and
  claiming, without classifying expired running jobs. A restart before a former
  worker's lease expired therefore left its job running indefinitely until the
  overall run duration limit, instead of recovering it after expiry.
- Correction: the application interval now invokes recovery before the pending
  tick guard, so expiry is examined even while unrelated local work is active.
  Recovery errors retain durable state and are reported through a fixed log
  message. Existing engine fencing and heartbeat checks remain authoritative.
- Regression: start a real SQLite-backed demo run with two permitted attempts;
  claim its job as a previous process with a still-valid 1,000 ms lease; start
  the replacement application worker; assert the job is initially running and
  subsequently completes with attempt 2, final output and `job.recovered`, with
  no second application restart. Polling is bounded to 2,000 ms.
- Verification: focused regression passed against the corrected application.
- Status: **remediated**.

## Boundary and behavior findings

- Run start resolves stored exact swarm and agent publications inside the
  transaction, recomputes design validation with server-owned metadata, checks
  executor availability, rejects unsupported credentials/workspaces, and passes
  actual public inputs to the engine. The strict request cannot substitute a
  caller-supplied graph or capability claim. Engine checks additionally reject
  tool grants and unsupported usage budgets before persistence.
- HTTP tests compare counts across runs, pins, sessions, turns, jobs, events,
  messages, approvals, checkpoints and delivery receipts. Invalid stored graphs,
  unavailable runtimes, invalid demo config, wrong/missing/unknown public inputs,
  missing versions and injected graph fields create no execution records.
- Input and activation handlers reject terminal, interrupted and cancelling runs
  before recording receipts. Paused and pausing runs may buffer validated input
  and triggers, but `schedule()` returns unless the run is queued/running. This
  preserves pause ordering without discarding explicitly submitted input.
- Host, Origin and Fetch Metadata checks remain outside the run routes; routes
  inherit the bounded request body and return `Cache-Control: no-store`. Errors
  from untrusted runtime/schema values use fixed messages. A single local user
  supplies approvals through the existing trusted local API boundary.
- Shutdown clears the interval, stops/aborts the engine, waits for pending work,
  then closes SQLite. Heartbeats and fenced commits remain engine responsibilities.
- The catalog and run page explicitly label demo execution as simulated. The
  default custom profile remains unavailable. Studio passes exact publication IDs
  to the launcher; the UI does not promise live providers or full Mission Control.

## Explicit scope limits and follow-up observations

- The run page polls once per second; it does not implement SSE. It provides
  start/history/detail/control and pending approval actions. Manual activation,
  additional input and reconciliation remain available through operational HTTP
  endpoints. Full Mission Control remains SWARM-017.
- Run history advertises its first-page limit and events advertise 200 records.
  The detail API also caps sessions, turns and approvals at 200, but does not
  include their next-page cursors. The UI should eventually label those truncated
  collections and provide paging, especially for pending approvals beyond the
  first page. This is a bounded UI observability limitation, not evidence that
  omitted records failed to persist.
- Recovery and maintenance currently enumerate all historical checkpoints and
  their jobs. With periodic recovery this makes idle work scale with accumulated
  history. Follow up with an active-run/expired-job query rather than claiming
  load behavior has been verified at large history sizes.

## Verification

- `vitest run apps/server/tests/run-api.test.ts -t 'abandoned lease'`: passed.
- `vitest run apps/server/tests/run-api.test.ts`: **7/7 passed**, including the
  recovery regression and the six existing run API integration cases.
- Scoped ESLint on the amended server test file passed.
- Browser tests were authored earlier by this reviewer but are run exclusively
  by the lead. No browser result or screenshot is claimed by this review.
