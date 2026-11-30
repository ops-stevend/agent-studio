# Testing

Status: SWARM-001 Vitest, Playwright, and CI harness implemented.

Root commands: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`,
and `pnpm build`. GitHub Actions runs all checks after frozen dependency installation.
Use Node24 and pnpm12.23.0. See the root README for browser installation.

SWARM-001 verification has passed 21 backend tests and two Chromium browser tests.
The first browser test uses the actual backend and checks its returned timestamp;
the second explicitly intercepts a failed network request, then restores the
real backend and checks recovery. No live AI integration is claimed.

SWARM-002 adds 43 domain tests, bringing the root suite to 67. Coverage includes
universal role fixtures, strict definitions/defaults, distinct edge contracts,
all execution entities, exhaustive lifecycle legality, schema safety/bounds,
versioned serialization, exact version pins, reduced overrides, and deep snapshot
immutability. Domain tests are also checked by TypeScript. Browser behavior is
unchanged; full GitHub CI still runs its existing end-to-end suite.

SWARM-003 brings the root suite to 93 tests, including 26 isolated SQLite cases.
Tests exercise reopen durability, raw SQL immutable-history guards (including
REPLACE), cross-run foreign keys, exact version pins, stale writers on separate
connections, transaction rollback, cursor pagination, migration rollback/checksums,
WAL-safe backups, metadata-only credentials, and actual CLI `.env` path resolution.
Browser tests use a unique temporary database instead of the user's project data.
The actual scheduler and provider integrations remain unimplemented.

SWARM-004 brings the root suite to 112 tests across 16 files and the browser suite
to eight Chromium cases. New coverage verifies frontend response validation,
network/conflict handling, safe UI-only layout persistence, component accessibility,
escaped JSON, actual dashboard projections and revisioned settings, all routes,
keyboard resizing/modal focus, responsive accessible names, and measured button
contrast in both themes. Production dark/editor screenshots are saved under
`docs/reviews/assets/`; the independent reviewer inspected them. Browser test
response fixtures are distinct from real local API/SQLite checks; no live AI
integration is claimed.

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
