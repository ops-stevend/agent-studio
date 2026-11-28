# Testing

Status: SWARM-001 Vitest, Playwright, and CI harness implemented.

Root commands: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`,
and `pnpm build`. GitHub Actions runs all checks after frozen dependency installation.
Use Node24 and pnpm12.23.0. See the root README for browser installation.

SWARM-001 verification has passed 21 backend tests and two Chromium browser tests.
The first browser test uses the actual backend and checks its returned timestamp;
the second explicitly intercepts a failed network request, then restores the
real backend and checks recovery. No live AI integration is claimed.

Use Vitest for domain, repository, engine, runtime contract, and policy coverage;
isolated temporary SQLite databases for persistence; and Playwright for browser
workflows. Cover meaningful acceptance behavior, authorization boundaries,
concurrency, retries, restart recovery, and regressions.

Distinguish evidence:

- Deterministic/demo: simulated agents exercise real orchestration.
- Mocked: controlled SDK responses verify adapters, not actual providers.
- Live: opt-in provider calls verify real credentials and SDK behavior.

Missing credentials mean live verification is unverified or blocked. Agent-reported
test results remain claims unless supported by independently recorded evidence.

For each milestone, record exact verification commands, outcomes, unmet criteria,
and limitations in its completion report and implementation status. SWARM-020
requires acceptance traceability, security/reliability review, browser inspection,
and measured representative performance, including graphs of at least 50 nodes.
