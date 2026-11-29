# Security and trust model

Status: SWARM-001 implements loopback binding, environment validation, host and
origin protection, Fetch Metadata checks, and structured logging redaction.
Other controls below remain requirements for subsequent milestones.

SWARM-003 adds mode0600 database/backup files, private newly created directories,
foreign keys, immutable history/pin triggers, optimistic revisions, transactional
routing, and strict credential-reference/settings schemas. Database, WAL, and
backup files are ignored by Git. Actual credential-secret storage and runtime
permission enforcement are still later work.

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
