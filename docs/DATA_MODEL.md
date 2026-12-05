# Data model

Status: SWARM-002 contracts, SWARM-003 SQLite repositories/migrations, and
SWARM-005 Agent Builder configuration contracts implemented.
SWARM-007 adds typed connection/control editing and conservative validation.
SWARM-008 communication policies and graph-readiness validation are in progress.

## Identifiers, versions, and instances

IDs are opaque strings of 1–128 safe characters, with no filesystem/network meaning.
UTC timestamps use ISO8601 with `Z`. Resolved validators and repositories enforce
relationships between definition, version, node, run, session, and artifact IDs.

Agent/swarm definitions distinguish `state: draft` with mutable `revision` and null
`versionId` from `state: published` with required `versionId` and `publishedAt`.
The stable `id` identifies the reusable definition. Persistence must reject
published writes and use optimistic concurrency for drafts; schemas alone cannot
enforce stored immutability.

An agent instance has its own graph `id` and a definition reference
`{definitionId, versionId}`. Multiple nodes can use the same version. Overrides
permit names, appended instructions, port-ID input defaults, and reduced limits.
They cannot patch grants, credentials, runtime identity, memory, or version refs.
`createRunSnapshot` checks exact referenced ports/defaults, rejects increased
limits, and prevents weakened required cost accounting.

Runs pin the swarm and exact per-node agent versions. Sessions belong to one
run/node and retain an optional opaque provider mapping. Turns represent individual
invocations: completing a turn does not complete its persistent session.

## Definitions and typed graphs

Agents include identity metadata, instructions, JSON runtime configuration,
credential/workspace references, ports, tools, memory, activation, lifecycle, and
limits. Engineering, research, and email fixtures use identical schemas.

SWARM-005 adds an optional role/responsibility description, parsed as an empty
string when absent. Roles remain arbitrary user text. Lifecycle configuration
includes `retry`: `maxAttempts` counts the initial attempt and defaults to 1,
with a range of 1–10; `initialDelayMs` defaults to 1,000; `maxDelayMs` defaults
to 30,000; `backoff` is `fixed` (default) or `exponential`. Delays are bounded
from 0 to 3,600,000 ms and the maximum cannot be below the initial delay.
These fields configure future execution; no retries run in SWARM-005.

Older definitions receive role and retry defaults when parsed. This does not
rewrite historical JSON or change a published version's stored content. Newly
serialized exports include the parsed defaults under the existing version-1
entity envelope.

Ports have stable ID/name/direction, JSON Schema, required status, optional input
default, cardinality, sensitivity, and optional semantic type. IDs are unique across
an agent's ports; names are unique within each direction. Rename the display name
without changing the ID. Cardinality describes delivery bundles; arrays are a
separate data contract. Binary data uses artifact references, not raw byte objects.

Data connections specify source/target node and port, delivery condition,
activation, mapping, correlation, queue, and required semantics. Communication
channels separately specify sender/recipient, message types, byte/count/rate
limits, approval, activation, and optional payload schema. Data edges grant no
conversational permission.

SWARM-007 adds `DataConnection.validationMode`, `static` by default or `dynamic`.
Compatibility evaluates the mapped output against the target input using a
conservative supported subset: primitive type sets, integer-to-number widening,
finite source constants/enums, homogeneous arrays, and simple object
properties/requirements/additional-properties rules. Identical valid schemas can
also be recognized directly. Unsupported constraints/combinators or uncertain
mapping paths return unknown, not a fabricated proof of compatibility. Known
incompatibility is an error even in dynamic mode. Unknown identity/static
connections are errors; explicit nonidentity mappings or dynamic mode retain
unknown results with warnings and mandatory actual-payload validation.

Swarms contain agent nodes, control nodes, both edge types, exposed port bindings,
execution policy, and canvas metadata. All seven controls have typed contracts:
swarm input/output, router, join, transform, human approval, and end. Conditions
and mappings are declarative. Cycles remain representable with finite policy limits.

## Execution records

| Entity          | Meaning and relationships                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| SwarmRun        | Swarm/per-node version pins, inputs/outputs, limits, lifecycle                                       |
| AgentSession    | Run/node/version, runtime and persistent provider mapping                                            |
| AgentTurn       | Session/run/node/task, sequence, correlation/causation, input/output                                 |
| Task            | Objective, requirements, acceptance, assignee/requester, parent, artifacts, review/revisions/verdict |
| MessageEnvelope | Unique/run/correlation/causation IDs, identities, type, JSON payload, delivery timestamps            |
| Artifact        | Producer/run/task/session, MIME/size/checksum, managed storage key and provenance                    |
| ApprovalRequest | Exact operation/parameters/fingerprint, requester, expiry, decision, consumption                     |
| ToolInvocation  | Agent turn, tool version, arguments/result, approval, idempotency, status                            |
| ExecutionEvent  | Run sequence, correlation/causation, actor, type/payload                                             |
| UsageRecord     | Run/session/turn/tool context, actual/estimated/unavailable tokens and USD cost                      |

Agent identities include run/session/node. Local schemas reject cross-run identities
in messages, tasks, events, approvals, and artifacts. Shape validation does not
authenticate senders; later services derive identity from execution context.
Approval replay/digest enforcement, artifact access scopes, and usage aggregation
belong to subsequent services. Event sequencing and foreign keys are implemented
in SWARM-003. Model-facing
artifact references expose ID/MIME/checksum; trusted storage uses managed object IDs.

## Validation and serialization

- `common.ts`: JSON values, IDs, references, policies, limits.
- `definitions.ts`: strict definitions and local uniqueness/direction checks.
- `execution.ts`: execution records and local relationship invariants.
- `lifecycle.ts`: frozen run/session/turn transition tables and helpers.
- `schema-contracts.ts`: JSON bounds, schema compilation, payload validation.
- `json-bounds.ts`: reusable plain-JSON bounds and descriptor checks.
- `flow-compatibility.ts`: conservative schema/mapping comparison and enabled data-cycle analysis.
- `serialization.ts`: bounded parsing, versioned envelopes, immutable snapshots.

Use `parseEntity` or deserializers for untrusted input. Exported raw Zod schemas
are for typed construction and do not replace boundary resource checks. Plain JSON
permits finite primitives, ordinary arrays, and plain objects. Bytes, functions,
getters, custom prototypes, sparse arrays, cycles, and undefined are rejected.
Bounds: depth 64; 20,000 values; 128 KiB/schema; 1 MiB/payload; 4 MiB/entity or snapshot.
Check both raw and default-expanded/wrapped data so successful serialization is
readable under the same limits.

JSON parsing deep-clones values without dropping own prototype-named keys. Mapping
field dictionaries preserve valid arbitrary names; canvas dictionaries validate
opaque-ID keys rather than silently discarding them. Actual payload validation
uses the original bounded value, with Ajv own-property checks so inherited
`constructor`, `toString`, or `__proto__` members cannot satisfy `required`.
Because the compiler cannot reliably preserve named `__proto__` entries in
schema-bearing maps such as `properties`, those declarations are explicitly
unsupported. Payload keys themselves remain supported: pattern-properties or
additional-properties contracts can validate them. Schema examples/default data
retain those keys.

Contracts use synchronous JSON Schema draft 2020-12, document-local refs, and
standard `ajv-formats`. Reject external loading and `$async`. Never coerce, insert
payload defaults, or remove properties. The compiler cache is limited to 64 schemas.
Regexes run synchronously; there is no hard CPU-isolation guarantee for hostile
patterns. Engine/runtime hardening must address that before claiming safe hostile
schema execution.

Entity envelopes use `format: swarm-studio`, `formatVersion: 1`, `kind`, and `value`.
Reject unknown versions/kinds/fields. Snapshot envelopes use
`swarm-studio-run-snapshot`, version 1. Snapshots require exact published agent
pins, reject missing/duplicate/unrelated versions, clone and deeply freeze all data.
Deserialization restores immutability. Editing source objects cannot alter a snapshot.

## Ownership and persistence

SWARM-002 enforces shapes, local invariants, defaults, legal transitions, bounded
serialization, and snapshot immutability. SWARM-003 enforces foreign keys,
immutable storage, optimistic revisions, and transactions. SWARM-007/008 resolve
graph-wide ports, runtime/tool metadata, required inputs, completion activation,
cycle bounds, and communication definitions before publication. A structurally
parsed graph is not automatically executable. Run-entry validation and operational
authorization remain obligations of SWARM-009 onward.

SWARM-003 implements the following persistence boundaries:

- Definitions have mutable owner rows and separate immutable published versions.
  Publishing clears the draft and increments the owner revision; editing a version
  creates a fresh draft revision. Archive/draft deletion preserves the owner and
  history. Version history pages sort by version ID; timestamps remain recorded.
- Published nodes, data connections, and communication grants are normalized and
  immutable. Composite foreign keys bind exact agent and swarm versions.
- Runs normalize per-node version pins, and their JSON pins must agree with those
  records and the referenced swarm nodes. Pin/configuration mutation and REPLACE
  are rejected by database triggers.
- Runtime records have validated complete JSON and indexed reference/state columns.
  Composite run/session/task/turn keys prevent cross-run execution orphans.
  Mutable records use revision-based compare-and-swap updates.
- Durable messages and optional activation jobs commit together. Jobs have durable
  idempotency keys. Events allocate per-run sequence numbers transactionally and
  reject updates, deletion, and replacement. Claiming/leases execute in SWARM-009.
- Runtime/message history uses indexed canonical UTC timestamps and stable ID
  cursors. Events use sequence cursors. Repository page sizes are bounded.
- Registered workspaces are canonical paths. Application settings have a typed
  schema and optimistic revision. Credential records hold protected-store locators
  only; actual secret storage is SWARM-014.

## Agent Library resources

Agent API resources wrap `{value, revision, archivedAt}`. `revision` is the owner
row's concurrency token, including when `value` is a selected immutable version;
it is distinct from a draft definition's revision field. Mutations that affect an
existing owner supply `expectedRevision` and return a conflict for stale writes.
Publishing creates an immutable version. Creating a new draft from a published
version copies its configuration into a mutable draft without changing history.

Create, duplicate, and import assign a fresh agent ID and draft identity; duplicate
and import preserve configuration and stable port IDs. Port reorder and rename
do not recreate ports. Archive hides an owner from the active library and retains
its versions. Search and state/tag/runtime filters run against persisted owners.

Version history uses opaque version-ID cursors and lexicographic ID ordering.
Generated version IDs are UUIDs: their ordering is deterministic pagination,
not publication chronology. Use recorded `publishedAt` timestamps for publication
times and exact version IDs for selection; do not infer the newest version from
the first or last UUID.

The catalog exposes configuration descriptors, common port presets, workspace
IDs/names, and credential reference IDs/provider labels. It excludes protected-store
locators and secret values. The Agent Builder retains unresolved references as
metadata warnings so definitions remain repairable. Swarm publication promotes
unknown runtime/tool/workspace/credential references to errors. Registered metadata
with unavailable execution remains publishable with a warning; configuration
validity alone never establishes execution readiness.

## Visual swarm design resources

SWARM-006 adds swarm resources with the same `{value, revision, archivedAt}`
ownership wrapper and revision-based mutations as agents. The editor projection
is `{resource, agents, diagnostics}`. `agents` contains unique exact published
versions referenced by nodes; unresolved pins are omitted from that array and
reported as errors. Two instances may share a published version while retaining
independent graph IDs, overrides, and positions. Publishing a newer reusable agent
does not change existing pins.

The palette selects the latest publication per nonarchived agent owner using
publication storage timestamps and an insertion-order tie-breaker, even when the
owner has since opened a new draft. This selection is separate from version history
pagination, which still orders opaque UUID/version IDs lexicographically. History
order must not be interpreted as publication chronology.

The canonical swarm definition persists agent/control nodes, distinct data and
communication connections, exposed bindings, execution policy, and canvas layout.
React Flow nodes/edges are derived views. A copy/paste operation assigns fresh node
and internal connection IDs, remaps their endpoints, and preserves stable port IDs
and published definition pins. It copies only connections wholly within the selected
nodes. Removing nodes also removes incident connections, positions, and affected
exposed bindings. Import/duplicate creates a new swarm owner while preserving the
graph's internal identities and pins; it does not import the referenced agent
definitions themselves.

Design validation checks exact references, endpoint nodes/port directions, exposed
binding contracts, input override values, reduced instance limits, required cost
accounting, and layout membership. Missing saved positions produce warnings;
orphaned layout entries and unresolved pins produce errors. Structurally valid
drafts can retain semantic errors for repair. Publication rejects these errors
without modifying the owner/history. SWARM-007 adds conservative mapped-schema
compatibility and enabled data-edge cycle checks. Finite positive activation and
duration defaults bound omitted execution policies; no extra raw-input flag is
required.

SWARM-008 adds server-owned catalog validation and actual activation-readiness
analysis. Required typed ports need valid defaults, compatible exposed input
bindings, or enabled valid data edges. Channels connect agent instances only;
conversations never satisfy typed ports. Readiness begins with external/default
seeds and configured input-free entries, then propagates through activating data
edges and enabled activating channels while respecting required input coverage.
Manual activation cannot invent missing typed data. Feedback components without a
seed are errors. `end_node` requires a reachable End control, and `outputs_ready`
requires exposed sources that can activate from those seeds. Bounded feedback is
permitted; budget exhaustion does not establish successful completion.

The validation API retains `{valid, diagnostics}`. Each diagnostic has severity,
code, path, and message, with optional `nodeId`, `connectionId`, `channelId`,
`portId`, `bindingId`, `nodeIds`, and `connectionIds`. The plural fields identify
feedback components; the singular fields support graph/inspector focus. Structural
diagnostics preserve available validated entity IDs without reflecting arbitrary
configuration values in their messages. No persistence migration is required:
channels already belong to the swarm definition and its immutable publications;
validation diagnostics are projections rather than stored graph state.

Both agent and swarm APIs build metadata from the same configured descriptor
catalog and database-owned workspace/credential references. The browser may use
that catalog in the optional shared-validator options for local diagnostics, but
HTTP publication always re-resolves stored pins and server metadata transactionally.
No execution endpoint exists yet. SWARM-009 must apply the authoritative gate to
run entry and check actual runtime/tool availability before scheduling. See
[ADR0008](adr/0008-communication-policy.md).

Connections enable foreign keys, recursive triggers, WAL, a five-second busy
timeout, and FULL synchronous durability. The synchronous transaction wrapper
supports nesting and rejects async callbacks/Promise results. SQLite migrations
are checksummed and transactional. Backup/migration procedures are in
[BACKUP_RECOVERY.md](BACKUP_RECOVERY.md).

## SWARM-009 execution persistence

Migration 0001 adds job lease generations and bounded error metadata, persisted
fair-dispatch sequence tables, immutable complete run snapshots with revisioned
JSON checkpoints, and immutable logical delivery receipts. Existing migration
0000 remains checksummed and unchanged. Snapshot writes validate full published
content against exact stored definition pins. Lease completion composes checkpoint,
results, events, and downstream scheduling in one immediate transaction.

## SWARM-010 collaboration records

Migration0002 adds per-recipient acceptance sequences, message-to-task/turn inbox
associations and immutable rejected-operation audit records. Message envelope
identity/payload stays immutable while delivery/processing metadata evolves.
Task state transitions, fixed requester/assignment authority, same-run parents and
artifacts, optimistic revision and exact bounded revision increments are enforced.
A backward-compatible nullable submissionSummary records submission/acceptance
summaries. Runtime invocation carries the exact current task and ordered inbox.
