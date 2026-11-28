# Reusable implementation prompts

The following prompts preserve the review and remediation instructions supplied
with the original Swarm Studio plan:

- [Implementation review](implementation-review.md).
- [Implementation remediation](implementation-remediation.md).

## Scoped handoffs

Delegate bounded implementation, investigation, or independent review work to
subagents where applicable. Give each agent the current specification ID,
repository paths to read, the precise question or deliverable, allowed edit scope,
and relevant evidence. Use the repository as durable context so each agent can
read the necessary documents without receiving the entire conversation.

A useful handoff includes:

- `AGENTS.md`, the current specification in `../specs/`, and
  `../IMPLEMENTATION_STATUS.md`.
- Relevant architecture, security, data-model, execution, and ADR documents.
- The branch or commit under review and affected source/test paths.
- Known limitations, exact verification commands and outcomes, and any earlier
  findings or remediation report.
- Whether the assignment permits edits or is inspection only.

Assign separate file ownership when agents edit concurrently. The coordinating
agent integrates changes, checks shared interfaces, and runs relevant verification.
Keep handoffs focused; do not omit requirements needed to assess the assigned work.

## Review cycle

1. Complete the current milestone and record implementation evidence.
2. Give a separate reviewer the review prompt and scoped handoff. The reviewer
   verifies actual code and behavior rather than accepting the completion report.
3. Save findings with stable IDs in a milestone-specific report, for example
   `../reviews/SWARM-001-review-01.md`.
4. When corrections are authorized, give the implementation agent the remediation
   prompt, original specification, and findings. Save its resolution report beside
   the review, for example `../reviews/SWARM-001-remediation-01.md`.
5. Re-review the changes and regression evidence independently. Record unresolved
   findings and the final verdict before updating acceptance status.

These example report paths describe future deliverables; no milestone review or
acceptance is implied by this documentation. Stop at the current milestone unless
the user has authorized continuing.
