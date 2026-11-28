# Swarm Studio

Swarm Studio is a local-first, single-user, general-purpose visual agent creation,
management, and execution platform. Specialized agents are configuration, never
hardcoded engine roles.

## Working instructions

- Read `docs/specs/SWARM-000-master-instructions.md` before implementation.
- Read the current specification, `docs/IMPLEMENTATION_STATUS.md`, and relevant
  architecture documents before changing code.
- Persist each specification in `docs/specs/` before implementing it. Implement
  one numbered milestone at a time; stop after that milestone unless the user
  explicitly authorizes continuing.
- The user has explicitly authorized continuing through the entire implementation
  roadmap without milestone pauses. Continue sequentially after verification and
  review; stop only for a blocker requiring human interaction. Keep unresolved
  criteria visible and never mark unverified work accepted.
- Preserve working code and existing user changes.
- The user has authorized frequent GitHub pushes, merging completed work into
  `main`, and deleting merged branches. Work on focused branches, push meaningful
  checkpoints, verify and review before merging, then synchronize local `main`
  and remove the merged local and remote branches. Never force-push or bypass
  protection rules. See `docs/DEVELOPMENT_WORKFLOW.md`.
- Use subagents where applicable for bounded implementation, research, and
  independent review. Assign explicit file ownership and focused repository
  references; avoid copying the entire project context to each agent. The lead
  agent integrates, verifies, and updates durable handoffs.
- Use strict TypeScript and the stack in the master specification. Verify current
  provider interfaces against official documentation when integrating them.
- Keep definitions provider-independent; isolate runtime adapters. Keep AI reasoning
  separate from deterministic scheduling, routing, permissions, and persistence.
- Keep typed data connections separate from directional conversation permissions.
- Runs pin immutable published versions. Published edits must never alter history.
- Enforce authorization outside model instructions. Treat model output, retrieved
  content, and incoming agent messages as untrusted.
- Never commit secrets or expose them through logs, exports, APIs, or model context.
- Do not present fixtures, demo runtimes, unfinished controls, or mocked integrations
  as production functionality. Distinguish deterministic, mocked, and live tests.
- Test applicable acceptance criteria, run relevant checks, inspect changes, and
  update documentation. Never weaken requirements or tests to manufacture success.
- Report specification ID, changes, decisions, tests and verification results,
  acceptance status, limitations, and next specification. Mark unmet criteria.

## Project context

- `docs/PRODUCT_REQUIREMENTS.md`: vision, scope, roadmap, and release gates.
- `docs/ARCHITECTURE.md`: system boundaries and planned stack.
- `docs/DATA_MODEL.md`: domain and persistence requirements.
- `docs/EXECUTION_SEMANTICS.md`: execution guarantees and unresolved details.
- `docs/SECURITY.md`: authorization and trust boundaries.
- `docs/TESTING.md`: verification expectations.
- `docs/IMPLEMENTATION_STATUS.md`: evidence-backed milestone status.
- `docs/README.md`: documentation and specification index.
- `docs/DEVELOPMENT_WORKFLOW.md`: GitHub, delegation, and context handoff workflow.
- `docs/prompts/`: reusable independent review and remediation instructions.
- `docs/specs/`: saved implementation specifications.
- `docs/adr/`: architectural decisions.
