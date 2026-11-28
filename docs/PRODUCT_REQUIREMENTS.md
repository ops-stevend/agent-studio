# Product requirements

Status: user-provided V1 plan; no implementation yet.

Swarm Studio must let a user create arbitrary agents with configurable instructions,
runtimes, tools, typed ports, memory, and limits; save and version them; assemble
visual teams; execute real work; and inspect and manage durable execution.
Engineering, research, correspondence, and structured data workflows must use the
same platform primitives.

## V1 scope

- Custom agent definitions and reusable libraries.
- Visual canvas, typed data connections, deterministic control nodes, and bounded cycles.
- Directional conversation permissions independent of data flow.
- Immutable published agent and swarm versions, import/export, and history.
- Durable concurrent execution, persistent sessions, messaging, delegation, and reviews.
- OpenAI Responses and official Codex SDK runtime adapters.
- Native tools, MCP integrations, registered local workspaces, and credential references.
- Scoped memory, knowledge, artifacts, and provenance.
- Approvals, execution limits, pause/resume/cancel, and restart recovery.
- Mission Control with durable SSE events and historical inspection.
- Versioned reusable sub-swarms with isolated permissions and inherited budgets.
- Editable templates and four verified reference swarms.

## Deferred scope

Autonomous agent creation or self-modification, multiplayer editing, unrestricted
dynamic networks, all provider adapters, public marketplaces, distributed workers
or memory, enterprise governance, full cron/webhook automation, billing,
recursive dynamic swarm generation, and multi-tenant SaaS.

## Release gates

1. Engineering: requirements → implementation → independent review → bounded
   revision, with managed session resumption and no manual feedback transfer.
2. Research: actual web research → fact checking → cited report, including bounded
   requests for more evidence.
3. Business automation: research → correspondence → review → human-approved
   email draft; external sending requires a configured connector and authorization.
4. Extensibility: users configure and execute a new agent type without source
   changes when its runtime and tools already exist.

Deterministic demos must be labeled simulated. Live provider execution needs
separate evidence. All mandatory functionality must be audited before a V1 claim.

## Specification handling

The full SWARM-000–020 specifications are saved under `docs/specs/`, indexed in
`README.md`. Reusable independent review and remediation prompts are saved under
`docs/prompts/`. Shared context documents and roadmap summaries do not replace
the full requirements and acceptance criteria.
