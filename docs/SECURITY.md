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
are tested independently of scheduling. Full graph/communication-policy enforcement
remains SWARM-008 and execution enforcement begins in SWARM-009.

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
