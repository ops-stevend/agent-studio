# SWARM-010 — Agent Messaging, Delegation and Collaboration

## Objective

Implement durable agent-to-agent communication and task delegation.

## Message bus

Provide a persistent message service supporting:

- Sending messages.
- Routing to authorized recipients.
- Retrieving agent inboxes.
- Tracking delivery and processing status.
- Correlating related messages.
- Deduplicating deliveries.
- Recording rejected messages.
- Message pagination and history.

A message envelope must contain authenticated sender identity derived from execution context, recipient, message type, payload, correlation ID, causation ID and run identity.

Agents must not be able to impersonate another sender.

## Task management

Implement durable tasks with:

- Objective.
- Requirements.
- Acceptance criteria.
- Assigned agent.
- Requesting agent.
- Parent task.
- Status.
- Related artifacts.
- Review findings.
- Revision count.
- Completion verdict.

Support task assignment, acknowledgment, progress, submission for review, revision requests, acceptance and failure.

Agents may use these facilities through validated orchestration actions.

## Agent-facing orchestration actions

Define structured actions including:

- send_message
- delegate_task
- request_information
- request_review
- submit_result
- request_revision
- complete_task
- emit_output
- request_approval
- escalate_to_human

The engine validates and authorizes every action.

Do not allow model-generated text to directly trigger privileged actions without structured validation.

## Review loops

Support the following behavior using generic task and messaging primitives:

1. Lead agent assigns a task.
2. Worker agent executes it.
3. Worker submits results.
4. Lead reviews results.
5. Lead accepts or requests changes.
6. Worker resumes its session and revises the work.
7. The cycle continues until accepted or bounded limits are reached.

The engine must not hardcode Architect or Developer roles.

## Execution guarantees

Implement ordering within agent inboxes, correlation tracking, duplicate handling and bounded message delivery.

Persist messages and related scheduling decisions transactionally.

Prevent unauthorized cross-run communication.

## Acceptance criteria

- Two custom agents can exchange authorized messages.
- Unauthorized messages are rejected and audited.
- Sender impersonation is prevented.
- Task delegation and review are durable.
- A deterministic implementation-review-fix loop completes without human intervention.
- Review limits produce an explicit escalation or failure.
- Agent inboxes and message history survive restart.
- Messages do not automatically activate agents unless configured to do so.

Add tests for permission enforcement, concurrency and repeated review loops.
