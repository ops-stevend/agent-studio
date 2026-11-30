# Architecture

Status: SWARM-001 application foundation and SWARM-002 domain contracts
implemented; SWARM-003 adds durable persistence. Execution services remain planned.

SWARM-004 adds the routed React shell, Tailwind/Radix component system, actual
dashboard/settings projections, TanStack Query server state, and UI-only Zustand
layout preferences. Shared API contracts are reused in the browser and backend.
Production deep links use a controlled HTML fallback; APIs/assets preserve 404s.
See [ADR0004](adr/0004-application-shell-state.md).

The local-first, single-user application uses strict TypeScript, pnpm workspaces,
React/Vite, XYFlow, Tailwind/shadcn, Zustand, TanStack Query, Fastify, SQLite/Drizzle,
Zod/Ajv, SSE, Vitest, and Playwright. Foundation dependency versions are pinned
in the workspace manifests and lockfile. Provider interfaces will be verified
when their adapters are implemented.

## Boundaries

- `apps/web`: visual editors and monitoring; never authoritative for authorization.
- `apps/server`: validated APIs, local application host, and execution services.
- `packages/domain`: provider-independent contracts, schemas, and lifecycle rules.
- `packages/engine`: deterministic scheduling, routing, lifecycle, and policies.
- `packages/runtimes`: provider adapters and capability metadata.
- `packages/tools`: tool contracts, grants, and integration execution.
- `packages/database`: migrations, repositories, durable jobs, and event journal.
- `packages/shared`: small shared utilities without provider coupling.

AI runtimes reason and perform authorized work. The engine owns scheduling,
communication, permissions, persistence, and lifecycle. Specialized roles belong
in editable definitions. Control nodes execute safe deterministic declarations.

The browser talks to the backend using REST snapshots and durable SSE updates.
SQLite is authoritative; browser storage is not the project database.

Detailed runtime contracts, scheduler claiming/lease transactions, and future API routes remain decisions
for their numbered specifications. Record implementation decisions in `adr/`.

SWARM-001 provides `/api/health`, environment validation, loopback hosting,
origin/host checks, request logging with redaction, a React health page, and
production static hosting. `packages/domain` now implements universal contracts,
payload/schema validation, legal transitions, versioned serialization, and frozen
run snapshots. `packages/database` implements Drizzle/SQLite schema, checksummed
migrations, definition/runtime/configuration repositories, transactional durable
job/message/event storage, and safe backups. The actual Fastify host opens the
database before listening and closes it during shutdown. Engine/runtime/tool
packages remain explicit scaffolds.
See [ADR 0001](adr/0001-foundation-toolchain.md).
