# Architecture

Status: SWARM-001 application foundation and SWARM-002 domain contracts
implemented; SWARM-003 adds durable persistence. Execution services remain planned.

SWARM-004 adds the routed React shell, Tailwind/Radix component system, actual
dashboard/settings projections, TanStack Query server state, and UI-only Zustand
layout preferences. Shared API contracts are reused in the browser and backend.
Production deep links use a controlled HTML fallback; APIs/assets preserve 404s.
See [ADR0004](adr/0004-application-shell-state.md).

SWARM-005 adds the Agent Library and tabbed Agent Builder, backed by actual
Fastify routes and SQLite definitions. `packages/shared/agent-api` owns the
resource, request, catalog, and diagnostic contracts. The agent editor loads as
a route module; the shell's smaller contracts remain separate from agent/Ajv
validation imports. See [ADR0005](adr/0005-agent-builder-metadata.md) and the
[usage guide](AGENT_BUILDER.md).

The server builds the catalog from pure runtime/tool descriptors, registered
workspace metadata, and credential reference IDs/provider labels. The default
runtime is a provider-independent custom configuration profile; the default tool
registry is empty. Descriptor support for model, workspace, or persistent-session
fields describes editable configuration, independently of `executionAvailable: false`.
Reasoning configuration is validated only when a descriptor declares its schema.
There are no SDK calls, provider model lists, executors, or authorization grants
implied by this catalog.

The API validates bounded JSON and domain contracts, checks registered configuration
schemas, and performs revision-based writes. Unknown runtime IDs remain editable
through advanced JSON configuration. Unresolved tool versions and workspace or
credential references produce warnings in the Agent Builder so imported definitions
remain inspectable and their grants can be revoked. Swarm publication applies the
stricter SWARM-008 reference checks described below. Later execution services must
resolve references and enforce authorization before invocation.

SWARM-006 implements a React Flow designer and Swarm Library against actual
Fastify/SQLite resources. The canonical editable state is a domain swarm definition
in a dedicated Zustand store. React Flow nodes and edges are projections, not a
second persisted graph. Selection, gesture history, and the local graph clipboard
remain editor state. Layout positions and viewport live in the definition.

`packages/shared/swarm-api` defines resource/list/history responses, design
diagnostics, and an editor projection containing the resource plus unique exact
published agent versions. The server resolves version pins, never substitutes a
current draft, and keeps missing references visible as diagnostics. The agent
palette separately queries the latest publication per active agent owner, including
owners with newer drafts. Existing nodes change version only through an explicit
upgrade of that instance.

Autosave serializes requests using owner-revision compare-and-swap. Each request
captures a local edit generation; its acknowledgment advances the saved generation
and revision without replacing newer local edits. Conflicts/errors pause the queue.
Drafts may preserve semantic design errors; publication checks the current design
transactionally. SWARM-008 extends the original reference/endpoint and override
checks with the graph and metadata checks described below. See
[ADR0006](adr/0006-visual-canvas.md) and the [Studio guide](SWARM_STUDIO.md).

SWARM-007 adds typed connection authoring and inspectors for all seven declarative
control kinds. The existing canonical graph, immutable agent pins, and autosave
ownership remain unchanged. Domain compatibility helpers return compatible,
incompatible, or unknown for a documented schema subset and inferred mappings;
they do not implement arbitrary JSON Schema subsumption. Shared design validation
resolves authoritative pinned ports before checking connections. Unknown identity
connections require an explicit dynamic-validation choice; an explicit nonidentity
mapping can retain unknown compatibility with a warning. Known incompatibility
remains an error in either mode. Actual payload validation is always required
before delivery.

Pure engine helpers evaluate safe conditions/mappings, ordered router selection,
and correlation-scoped join candidates. They are deterministic functions rather
than a scheduler, durable routing service, or approval executor. Enabled data-edge
cycles remain representable; finite activation/time bounds and selected completion
paths are validated without claiming that bounds prove successful completion.
The inspector also exposes advanced execution-policy and public-binding JSON.
Operational delivery and actual execution remain later milestones.

SWARM-008 adds directional communication authoring through Data, Communication,
and Combined graph views, a permission matrix, and per-agent incoming/outgoing
inspectors. These views edit the canonical `communicationChannels` collection;
they do not infer grants from data connections. The pure engine policy gate
checks a proposed message against explicit channels and trusted caller context.
It returns authorization/approval decisions and proposed effects; durable delivery,
usage reservation, approval consumption, and activation remain responsibilities of
later transactional execution services.

`validateSwarmDesign(swarm, agents, { catalog })` combines bounded domain parsing,
exact version/port resolution, configuration validation, typed input coverage,
public binding compatibility, control configuration, communication endpoints, and
feedback/completion analysis. The optional catalog supports existing pure callers;
the HTTP validation, editor projection, and publication paths always construct it
on the server through `buildAgentCatalog`. Both agent and swarm APIs share that
builder and configured runtime/tool metadata. Credential and workspace records
come from SQLite rather than caller-supplied validation state. Browser validation
uses the same contracts for feedback; it cannot authorize publication.

A required input needs a schema-valid port or instance default, compatible public
binding, or enabled valid data connection. Conversation messages never fill typed
ports. Activation reachability begins with usable external inputs/defaults and
valid input-free entries, then follows enabled activating deliveries/channels only
when the recipient's required typed inputs can be assembled. Manual activation
alone cannot supply a missing required port. Unseeded feedback is rejected;
legitimate seeded loops remain valid under finite activation/message/time bounds.
End-node and exposed-output completion also require reachable activation sources;
an isolated starter does not make an inactive message-only branch executable.
Structural reachability remains a possibility check, not proof that a conditional
branch or model invocation will successfully complete.

Diagnostics retain severity, code, path, and message, plus optional node,
connection, channel, port, binding, and component identifiers for graph focus.
Messages avoid reflecting configuration values. Invalid semantic drafts remain
repairable; publication re-resolves the stored design and rejects errors in the
same transaction as revision checking and immutable-version creation.

A registered custom configuration profile remains publishable while execution is
unavailable; that condition produces a warning. Unknown runtime IDs, unsupported
tool grants, unavailable credential/workspace references, and invalid registered
configuration are errors for swarm publication. These are definition checks rather
than a claim of executable adapters. There is no run-entry HTTP endpoint yet;
SWARM-009 must reuse authoritative validation before accepting execution work.
See [ADR0008](adr/0008-communication-policy.md).

JSON bounds are shared between domain parsing and schema/payload validation through
`json-bounds.ts`. Lossless cloning preserves own JSON property names, including
`__proto__`, without invoking setters; typed dictionaries validate keys before
creating own properties. Ajv validates the original bounded payload with
`ownProperties: true`. Unsupported named `__proto__` schema-map declarations are
explicitly rejected instead of silently changing a contract.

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
database before listening and closes it during shutdown. The engine remains a
boundary without scheduling; its SWARM-007 helpers are pure deterministic data-flow
operations. Runtime/tool packages currently supply configuration metadata only.
See [ADR 0001](adr/0001-foundation-toolchain.md).

SWARM-009 implementation adds a SQLite-backed `ExecutionEngine`, fenced job claims,
revisioned checkpoints, full immutable run snapshots, and a minimal executor
contract. The demo executor is explicitly simulated. Server run entry resolves
stored pins and authoritative configuration before writes. The basic run page
polls bounded REST snapshots; full SSE monitoring remains SWARM-017. See
[ADR0009](adr/0009-durable-execution.md). Independent reviews accepted this scope; verification and delivery status remain
in `IMPLEMENTATION_STATUS.md`.

SWARM-010 extends the existing engine with strict structured actions and task-aware
activation context. Inboxes use durable acceptance sequence, assignments and
processing status. Task lifecycle/authority and artifact relationships are enforced
in repositories and action execution. Exact communication approval continuations
are deterministic internal jobs, not repeated model turns. API/UI inspection uses
real bounded, paginated records. See [ADR0010](adr/0010-durable-collaboration.md)
and final verification status before treating this milestone as accepted.
