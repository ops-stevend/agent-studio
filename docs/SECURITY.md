# Security and trust model

Status: SWARM-001 implements loopback binding, environment validation, host and
origin protection, Fetch Metadata checks, and structured logging redaction.
Other controls below remain requirements for subsequent milestones.

SWARM-003 adds mode0600 database/backup files, private newly created directories,
foreign keys, immutable history/pin triggers, optimistic revisions, transactional
routing, and strict credential-reference/settings schemas. Database, WAL, and
backup files are ignored by Git. Actual credential-secret storage and runtime
permission enforcement are still later work.

SWARM-005 validates bounded agent JSON at API boundaries, rejects invalid port
schemas/defaults and duplicate port names/IDs, and uses optimistic revisions to
prevent stale writes. Published versions remain protected by repository rules and
database triggers. Import creates a new draft identity; it cannot overwrite an
existing owner or published version. Agent routes use `Cache-Control: no-store`.

Runtime configuration rejects inline credential material under conventional keys
such as `apiKey`, `token`, `password`, `accessToken`, `authorization`, and
`privateKey`, including nested objects and arrays. This check is scoped to runtime
configuration: legitimate port schemas with `token` or `password` properties
remain valid. API diagnostics avoid echoing submitted values. Export/read paths
also reject stored definitions that fail the credential-material guard.

This is a configuration guard, not protected secret storage or a general-purpose
secret detector. Instructions, descriptions, and arbitrary custom key names are
ordinary persisted text; never paste credentials there. The builder accepts
opaque credential references and the catalog returns only their ID/provider/label
metadata. Secret storage and runtime credential resolution remain future work.

Runtime/tool descriptors confer no execution authority. The shipped tool catalog
is empty, and all runtime descriptors explicitly report unavailable execution.
Unresolved imported runtime IDs, tool versions, credential references, and workspace
references produce configuration warnings so users can inspect and repair them.
Future invocations must independently resolve registered capabilities and enforce
permissions, resource scopes, budgets, and approvals outside model instructions.

SWARM-006 adds bounded swarm API parsing, revision checks, immutable publication,
and exact-version editor projections. The server resolves stored agent pins instead
of trusting client-supplied published definitions. Drafts may retain unresolved
references and other design diagnostics so users can repair them; publication
requires the current design to have no errors and runs inside a transaction.
Input defaults must match referenced input schemas, instance overrides cannot
increase finite agent limits, and required cost accounting cannot be weakened.

Swarm JSON exchange preserves data edges separately from directional conversation
permissions. Imported connections can be inspected and removed in this milestone;
their presence does not authorize communication or tools. SWARM-007 now authors
data connections and all control configurations; no execution action, scheduler,
provider call, or human-approval decision is supplied by the canvas. Pure operators
are tested independently of scheduling. SWARM-008 adds authoritative graph/design
validation and pure communication-policy evaluation; execution enforcement begins
in SWARM-009 and durable messaging follows in SWARM-010.

Autosave conflicts pause further writes and retain local edits. Reloading is an
explicit choice that discards the unsaved graph; users can export local JSON first.
Clipboard operations are internal editor state and do not grant operating-system
clipboard, filesystem, or network permissions. Persisted graph text is rendered as
React text/escaped JSON; it is not evaluated as code.

SWARM-007 treats conditions and mappings as bounded declarative data, never
JavaScript or shell expressions. JSON Pointers select own properties. Router and
join helpers use deterministic rules; join candidates remain scoped to the same
run, node, and correlation group. Dynamic validation permits unknown static
compatibility with a warning; it does not override known incompatibility or exempt
actual payloads from target-schema checks. Finite feedback caps prevent an
unbounded configuration but do not prove successful termination; reaching a cap
is exhaustion, not success.

Domain JSON parsing preserves legitimate own keys through a bounded clone rather
than silently normalizing them. Bounds reject getters, custom prototypes, sparse
arrays, extra array properties, cycles, nonfinite values, and excessive depth/size.
Ajv checks the original bounded payload and uses `ownProperties: true`; inherited
prototype members do not satisfy required fields. Named `__proto__` entries in
schema-bearing maps are explicitly rejected because the compiler cannot reliably
preserve their meaning. This restriction applies to schema declarations, not
ordinary payload keys, which remain preserved and can be validated through
pattern/additional-properties schemas.

## Communication policy and design validation

SWARM-008 evaluates conversational permission independently of data delivery in
`packages/engine/src/communication-policy.ts`. Missing grants deny permission;
grants are directional, disabled grants deny, and duplicate directional grants
are rejected rather than merged. Typed data connections never grant arbitrary
conversation. Incoming payloads remain untrusted data and cannot change policy,
authenticated identity, usage, or approval resolution.

The engine caller must resolve channels from the immutable swarm version pinned
by the run. It supplies authenticated sender identity, the authoritative current
session roster, injected time, scoped usage, and any approval-service result as
trusted context. Neither a TypeScript type nor a structurally valid JSON object
establishes authentication. Never construct this context or its policy fields
from model output, received messages, imported policy claims, or frontend state.
The evaluator checks exact run/node/session identities against that context and
rejects cross-run communication, sender impersonation, and stale recipient
sessions. This helper authorizes agent-to-agent proposals only; human and system
message senders require separately authenticated service paths in future work.

A proposed envelope must be pending and unprocessed. The channel limits allowed
message types, the complete normalized envelope serialized as compact UTF-8 JSON,
and optional payload-schema validation against the actual bounded payload.
Candidate envelopes also have a 1 MiB JSON resource cap. Own payload keys remain
preserved; payload validation does not coerce or strip data. Cumulative count and
sliding-window rate checks use trusted accepted/reserved usage scoped to the run
and channel, including sends from replaced sessions. Malformed snapshots and
future timestamps fail closed. Snapshot completeness remains a caller obligation.

Approval is never an untrusted Boolean. An `always` channel requires approval;
a `policy` channel requires explicit trusted resolution and denies unresolved
policy. The approval snapshot must be approved, unexpired, and unconsumed, and
must match the entire operation: immutable swarm reference, full normalized
channel policy, and full normalized message. Structural comparison preserves own
JSON keys and ignores object-key order. A changed payload, recipient, session,
correlation, policy, or version cannot reuse the reviewed operation. Approval
snapshots come from the trusted approval service; this pure evaluator does not
authenticate a human decision or make the snapshot durable.

Authorized results return the exact validated operation and proposed acceptance,
approval-consumption, and recipient-activation effects. They do not deliver a
message, activate an agent, reserve usage, or consume approval. SWARM-009/010/016
must recheck authoritative state and atomically reserve usage, consume the exact
approval where required, and persist the message and scheduling decisions before
delivery. Reusing snapshots without that transaction permits replay or concurrent
limit overruns; pure policy tests do not establish durable replay prevention.

The server recomputes graph/design diagnostics using stored exact agent versions
and registered capability metadata. Client diagnostics or edited frontend state
do not authorize publication. Missing references, unsupported grants, invalid
configuration, unresolved required inputs, and invalid communication/activation
structure block publication. Registered metadata with unavailable execution can
remain a design warning: publishing a valid definition is not execution readiness
or a grant to invoke a provider/tool. Before enqueueing a future run, the execution
service must revalidate the pinned graph, actual inputs, available executors,
credentials, grants, budgets, and approvals. SWARM-008 exposes no run-start path.

Schema regular expressions still execute synchronously. Bounds and conservative
compatibility are not CPU isolation for hostile regexes; that limitation remains
open for later hardening and must not be presented as resolved by SWARM-007.

- Bind locally by default; constrain development CORS and protect local API origins.
  Single-user operation still requires protection from untrusted browser origins.
- Deny tools and conversational communication by default. Data edges authorize only
  their declared delivery. Authenticate agent identities from execution context.
- Enforce grants, resource scopes, budgets, and approvals outside model instructions.
  Model output and retrieved or received content cannot elevate permissions.
- Bind one-time approvals to the exact reviewed operation and parameters; prevent replay.
- Store secrets outside ordinary records through protected storage and references.
  Redact logs; omit secrets from exports, APIs, and model context.
- Canonicalize workspace paths and handle symlink escapes. Enforce read-only and
  network policies with supported sandbox/OS mechanisms or reject the configuration.
- Restrict HTTP destinations, redirects, response sizes, and private network access.
- Require explicit MCP registration and trust. Discovery does not grant execution.
- Safely render untrusted artifacts, Markdown, and HTML.
- Swarm runtime agents must preserve dirty worktrees and user changes and must not
  automatically push or merge. Repository development follows the user's standing
  authorization in `DEVELOPMENT_WORKFLOW.md`.
- Audit authorization failures and human interventions. Reconcile uncertain external
  side effects after interruption rather than duplicating them.

Adversarial tests and the SWARM-020 audit must verify these boundaries.

## SWARM-009 execution boundaries

The initial available executor is explicitly simulated and has no filesystem,
network, credential, or tool effects. Run entry revalidates stored published pins,
actual input contracts, and executor availability. Unsupported tooling and usage-
dependent budgets fail closed. Sender identities are generated by the engine;
runtime messages cannot choose a different authenticated sender. Directional
communication policy remains independent of data delivery.

Lease generations and expiry fence commits. Cancellation revokes leases before
later callbacks can route results. Uncertain outcomes require explicit operator
reconciliation. Human Approval controls bind decisions to their persisted operation
fingerprint; generic message/tool approval services remain later milestones.

## SWARM-010 action authorization

Strict bounded action proposals reject sender/run/session and approval/verdict
fields. Engine context supplies identity; message grants remain directional.
The original task requester reviews, while the assignee submits. Artifact and parent
references remain scoped to the run. Invalid action effects roll back atomically,
with a separate durable rejection audit. Completion cannot ignore unresolved tasks.
Approved message continuations recheck exact operation/session/task/correlation,
expiry and reserved message budgets before consumption and delivery. They never
reinvoke the model. Informational human requests do not dispatch tools or grant
workspace access. Defaults establish typed readiness only in their own authorized
activation group; task and correlation payloads cannot mix.
