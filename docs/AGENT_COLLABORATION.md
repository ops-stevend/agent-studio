# Agent collaboration

SWARM-010 adds durable task delegation and inboxes to the simulated demo executor.
Real AI adapters arrive later. The same general task and message contracts will
be available to those adapters; agent roles remain ordinary configuration.

## Configure a simulated review loop

Create two agents with no typed ports for this first example. Select the
**Deterministic test/demo (simulated)** runtime, stateless memory, reactivation
enabled, and turn-complete lifecycle. Configure the first agent for required-input
activation (an input-free entry) and the second for message activation.

The first agent's advanced runtime JSON can contain:

```json
{
  "steps": [
    {
      "actions": [
        {
          "type": "delegate_task",
          "recipientNodeId": "worker",
          "objective": "Prepare a cited summary",
          "requirements": ["State uncertainties"],
          "acceptanceCriteria": ["Include sources"]
        }
      ]
    },
    {
      "actions": [
        {
          "type": "request_revision",
          "findings": [{ "severity": "warning", "description": "Add supporting sources" }]
        }
      ]
    },
    { "actions": [{ "type": "complete_task", "summary": "Revision accepted" }] }
  ]
}
```

The second agent's configuration can contain:

```json
{
  "steps": [
    { "actions": [{ "type": "submit_result", "summary": "Initial simulated summary" }] },
    {
      "actions": [{ "type": "submit_result", "summary": "Revised simulated summary with sources" }]
    }
  ]
}
```

Publish both agents and place them in a swarm. Export the draft swarm JSON to
find the second instance's actual node ID, then replace `worker` in the first
agent's runtime configuration with that ID. Publish the updated agent and use
Studio's explicit version upgrade for its instance. An imported ordinary swarm
definition can instead provide stable instance IDs from the start.
Enable a directional channel from the first agent to the worker permitting
`task_assignment` and `review_feedback`, and a reverse channel permitting
`review_request`. Enable recipient activation on both. Set finite turn/message/
duration limits and a revision cap of at least one; choose all-terminal completion.
Publish and launch through the execution page.

These are simulated steps, not actual research or source verification. The engine
performs real persistence, permission checks, routing and task transitions. No task
ID is hardcoded: omitted task IDs resolve the current activation's persisted task.

## Inspect execution

The execution page shows delegated tasks, message history, per-session inboxes and
rejected operations. Task records include requirements, acceptance criteria,
requester, assignee, findings, revision count, submission summary and verdict.
Inbox records include acceptance sequence, task association, assigned turn and
delivery/processing status. History and inbox controls load further pages.

Communication permissions remain directional and independent of typed data edges.
Disabling activation retains a readable inbox message without waking the recipient.
A later legitimate activation may consume it. A message trigger never fabricates
required typed input data or grants a new tool or workspace capability.

## Structured actions and authority

Supported proposals are `send_message`, `delegate_task`, `request_information`,
`request_review`, `submit_result`, `request_revision`, `complete_task`, `emit_output`,
`request_approval`, `escalate_to_human`, `acknowledge_task`, `report_progress` and
`fail_task`. Action batches are bounded to 100 actions and 1 MiB; schema validation
also applies after defaults are inserted. No action accepts a sender, run/session
identity, verdict, revision counter, message ID or approval status.

The assignee submits work. The original requester accepts or requests revisions.
An assignee cannot accept its own delegated work. Revision exhaustion becomes an
explicit failure, and unresolved work prevents successful run completion.
Artifacts must refer to actual authorized stored artifacts; these actions do not
create files or externally send correspondence.

Channels requiring approval withhold actual delivery until the exact operation is
approved. Approval continuation does not rerun the originating agent. Expiry,
rejection, changed operation bindings or replay cannot authorize delivery.
An unresolved policy approval fails closed. Generic approval/escalation details
confer no executable capability.

## REST inspection

- `GET /api/runs/:id/tasks?limit=50&cursor=...`
- `GET /api/runs/:id/messages?limit=50&afterCreatedAt=...&afterId=...`
- `GET /api/runs/:id/inbox/:sessionId?afterSequence=0&includeProcessed=true`
- `GET /api/runs/:id/rejections?limit=50&cursor=...`

Run/session scope is checked by the backend. Cursors are returned by the previous
page. Trusted manual activation accepts an optional task ID, with related-node and
run validation; it cannot bypass typed-input contracts. Full operational task
boards and live graph/SSE remain SWARM-017.
