# Testing

Status: verification policy recorded; no test harness or application exists yet.

SWARM-001 establishes lint, typecheck, test, test:e2e, build, and CI commands.
Do not report those commands as passing until they exist and have been run.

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
