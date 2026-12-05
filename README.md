# Swarm Studio

A local-first platform for creating custom AI agents, assembling visual swarms,
and executing and monitoring their work through managed runtimes.

**Current scope:** SWARM-001–009 foundation, domain contracts, persistence, application shell,
custom Agent Builder and Library, and Visual Swarm Studio. SWARM-008 adds communication
policies and authoritative graph validation.
The frontend shows real persisted dashboard counts and local API status. Agent/swarm schemas, lifecycle validation,
serialization, and immutable snapshots are available in `packages/domain`.
Agent/swarm definitions and execution records persist in local SQLite through
repositories. The server opens and migrates the database on startup. The shell has
nine routes, command navigation, resizable panels, notifications, and saved dark/light
preferences. The Agent Library creates, searches, filters, duplicates, archives,
imports, and exports real persisted definitions. The tabbed Agent Builder edits
identity, runtime configuration, typed ports, tool grants, and behavior, with
validation, a node preview, immutable publishing, and version history.
See the [Agent Builder guide](docs/AGENT_BUILDER.md).

The React Flow canvas and Swarm Library provide published-agent instances, instance
overrides, layout/viewport persistence, undo/redo, copy/paste, revisioned autosave,
and swarm versioning/import/export.

**SWARM-007 Typed Data Connections and Control Nodes.** The
implementation adds connection authoring and inspectors, conservative schema
compatibility, explicit dynamic-validation warnings, all seven control editors,
declarative mappings/conditions, and bounded feedback-cycle analysis. Verification
and independent acceptance are tracked in
[implementation status](docs/IMPLEMENTATION_STATUS.md). See the
[Swarm Studio guide](docs/SWARM_STUDIO.md) for current controls and limits.

SWARM-008 adds Data, Communication, and Combined graph views, a directional
permission matrix, channel inspectors, and diagnostics that focus affected graph
entities. The graph and matrix edit the same persisted channels independently of
typed data connections. Backend validation resolves pinned agent versions and
server-owned configuration metadata before publication. Semantic errors remain
editable in drafts; invalid graphs cannot publish. Feedback needs valid typed
input seeds and finite bounds, and selected completion destinations must be
reachable through actual activation paths. See the
[communication policy decision](docs/adr/0008-communication-policy.md).

SWARM-009 durable execution is implemented and independently accepted. It adds
leased SQLite jobs, immutable full execution snapshots, correlated input readiness,
control handlers, recovery, and a clearly labeled **simulated deterministic demo**
executor. The basic execution page uses real persisted run state and exposes
pause/resume/cancel. See [execution guide](docs/EXECUTING_SWARMS.md) and
[implementation status](docs/IMPLEMENTATION_STATUS.md) for verification and open findings.

SWARM-010 collaboration is implemented and undergoing final verification. Strict
structured actions, durable ordered inboxes, task delegation, bounded review and
revision, operation-bound communication approvals and rejection audits extend the
same engine. The execution page inspects actual tasks, message history, inboxes
and rejected operations. See the [collaboration guide](docs/AGENT_COLLABORATION.md)
and [implementation status](docs/IMPLEMENTATION_STATUS.md) for evidence and gates.

The custom runtime profile remains configuration-only; real OpenAI/Codex adapters
arrive in SWARM-012/013. The tool catalog is empty. Unknown runtime/tool/workspace/
credential references block swarm publication. Execution also validates actual
inputs and available executors before creating work.
No credentials are needed. Credential references are metadata; protected secret
storage is not implemented.

## Requirements and startup

Use Node.js **24 LTS** (tested with 24.22.3) and **pnpm 12.23.0**. Install Node
through your preferred version manager; `.node-version` records the tested version.
Install the pinned package manager if needed:

```sh
npm install --global pnpm@12.23.0
pnpm install --frozen-lockfile
pnpm dev
```

Open **http://127.0.0.1:5173**. The API listens on **http://127.0.0.1:3001**.
Both processes stop when you interrupt the root development command. The frontend
proxies `/api` to the local backend. No `.env` file is required; `.env.example`
documents optional overrides. To use it, copy it to `.env` at the repository root.
Environment variables already set in the process take precedence.

The database defaults to `.swarm/studio.sqlite` at the repository root. Set
`SWARM_DATABASE_PATH` in root `.env` to change it. Repository and database CLI paths
resolve relative to the repository root. Development and test commands first build
shared packages so a clean checkout has their declarations and runtime modules.

`HOST` must be a loopback address. `PORT` configures the backend; the frontend
proxy reads these same address settings from the environment or root `.env`. `WEB_ORIGIN`
must match the browser's development origin. Use the documented `127.0.0.1` URL.

## Build and production startup

```sh
pnpm build
pnpm start
```

Open **http://127.0.0.1:3001**. Production serves the compiled frontend and API
from the same Fastify process, with same-origin access checks. `pnpm start` sets
`NODE_ENV=production`; scripts currently target a POSIX shell. Build output is
generated locally and excluded from Git. Development tooling must be installed
to build; do not use a production-only dependency install before building.

## Verification

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install --with-deps chromium
pnpm test:e2e
```

The browser tests launch and stop their own development servers; ports 3001 and
5173 must be free. Playwright's `--with-deps` setup targets supported Linux systems
and may need administrator access for OS libraries. CI uses Ubuntu. Unsupported
distributions may require equivalent libraries or an officially supported host.
Tests cover actual health delivery, navigation, persisted settings, keyboard/focus,
responsive layout, text contrast, and separately labeled network-failure recovery.
Agent tests also exercise real local API/SQLite CRUD, versioning, JSON import/export,
typed ports, and editor workflows. Fixture tool descriptors test configuration only.
There are no live AI runtime or provider integration tests.

## Workspace

- `apps/web`: React/Vite interface.
- `apps/server`: Fastify API and production static host.
- `packages/domain`: validated definitions, execution records, and serialization.
- `packages/database`: SQLite repositories, immutable versions, and migrations.
- `packages/runtimes` and `packages/tools`: configuration descriptors; execution is future work.
- `packages/shared`: application, agent/swarm API contracts, and graph validation.
- `packages/engine`: pure data-flow and communication policy helpers; scheduling is future work.
- `tests/e2e`: Playwright browser coverage.
- `.github/workflows/ci.yml`: install, lint, types, unit tests, build, browser tests.

## Database maintenance

```sh
pnpm db:migrate
pnpm db:backup backups/studio-backup.sqlite
```

Backups use SQLite's online backup mechanism and refuse to overwrite a destination
or create a backup from a missing source. Read the
[backup and recovery guide](docs/BACKUP_RECOVERY.md) before restoring files.

Read [AGENTS.md](AGENTS.md), the [documentation index](docs/README.md), and the
[implementation status](docs/IMPLEMENTATION_STATUS.md) for full requirements,
progress, verification evidence, and the next bounded task.
