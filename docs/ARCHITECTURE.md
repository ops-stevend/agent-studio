# Architecture

Status: planned architecture from SWARM-000; no runtime implementation.

The local-first, single-user application uses strict TypeScript, pnpm workspaces,
React/Vite, XYFlow, Tailwind/shadcn, Zustand, TanStack Query, Fastify, SQLite/Drizzle,
Zod/Ajv, SSE, Vitest, and Playwright. Dependency versions will be verified in
SWARM-001. Provider interfaces will be verified when their adapters are implemented.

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

Detailed runtime contracts, queue transactions, and API routes remain decisions
for their numbered specifications. Record implementation decisions in `adr/`.
