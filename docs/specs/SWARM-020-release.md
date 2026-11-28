# SWARM-020 — V1 Release Audit, Hardening and Acceptance

## Your role

Act as an independent senior software engineer, security reviewer and QA lead.

Do not assume previous completion reports are accurate. Verify the actual repository and runtime behavior.

## Objective

Evaluate Swarm Studio against all specifications SWARM-000 through SWARM-019, correct defects and prepare a usable V1 release.

## Requirements audit

Create a traceability matrix mapping every mandatory acceptance criterion to:

- Implementing source files.
- Automated tests.
- Manual verification where applicable.
- Current pass, fail, partial or blocked status.

Record deviations explicitly.

## Functional verification

Verify:

- Custom agent creation and editing.
- Typed inputs and outputs.
- Runtime configuration.
- Agent and swarm versioning.
- Visual graph editing.
- Data connections.
- Directional communication permissions.
- Graph validation.
- Durable execution.
- Concurrent agents.
- Review and revision loops.
- Session persistence.
- OpenAI runtime.
- Codex runtime.
- Tool permissions.
- MCP integration.
- Knowledge and artifact management.
- Human approvals.
- Pause, resume and cancellation.
- Restart recovery.
- Mission Control.
- Sub-swarm execution.
- Import and export.
- Reference templates.

## Security review

Audit:

- Unauthorized tool invocation.
- Agent identity impersonation.
- Unauthorized messaging.
- Cross-run and cross-workspace data access.
- Path traversal and symlink escapes.
- Secret leakage.
- Unsafe HTML rendering.
- Prompt-injection consequences.
- HTTP SSRF.
- Approval replay and parameter mutation.
- Unbounded execution.
- Unsafe runtime configurations.
- Local API exposure.
- Malformed imports.
- External side-effect duplication.

Add regression tests for identified defects.

## Reliability review

Test:

- Application restart during execution.
- Runtime timeout.
- Runtime process termination.
- Provider rate limiting.
- Malformed structured output.
- Duplicate events.
- Stale job leases.
- Database write failures.
- Rejected approvals.
- Cancellation during execution.
- Lost real-time connection.
- Conflicting editor changes.
- Child-run failure.

Do not claim exactly-once execution of external operations when it cannot be guaranteed.

## Performance review

Test representative graphs with at least 50 nodes and runs with substantial message and artifact histories.

Measure behavior and document results rather than inventing performance claims.

## User experience review

Inspect the actual application in a browser.

Verify that core buttons work, error states are actionable, navigation is coherent, and no production screen relies on fabricated data.

## Release deliverables

Produce:

- Updated README.
- Installation and startup guide.
- Credential configuration guide.
- User guide.
- Agent creation tutorial.
- Swarm design tutorial.
- Runtime adapter development guide.
- Tool integration guide.
- Security and trust model.
- Troubleshooting guide.
- Database backup and recovery guide.
- V1 release notes.
- Known limitations.
- Final acceptance report.

## Verification

Run the complete lint, typecheck, unit test, integration test, end-to-end test and production build suite.

Run actual provider integration tests when authorized credentials and prerequisites are available.

Distinguish all mocked, deterministic and live tests in the final report.

## Release gate

Do not label the application fully functional if mandatory functionality is missing.

Do not treat unavailable credentials as evidence of provider integration success.

Fix blocking issues. If any cannot be fixed, document them and provide an accurate release-candidate status.

The final report must identify remaining blockers, security concerns, unverified integrations and explicitly deferred functionality.
