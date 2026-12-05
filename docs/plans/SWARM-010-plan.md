# SWARM-010 implementation plan

Start from SWARM-009 merge `b6a4e303a3848b23e84e2ba0b492e41f372d4cd5`
on `feat/swarm-010-collaboration`. The saved specification remains authoritative.

## Work and ownership

1. Domain delegate owns strict orchestration action contracts, task legal lifecycle
   transitions, and runtime task/inbox context in domain source and tests.
2. Persistence delegate owns durable acceptance-order inbox sequences, delivery/
   processing/turn-assignment state, rejection audit storage, task repository
   invariants, migration 0002 and database tests. Never change prior migrations.
3. Engine delegate owns task-aware activation/routing, structured action execution,
   authorization, task/review limits, operation-bound messaging approvals and
   engine tests. Preserve the SWARM-009 lease/checkpoint foundation.
4. Lead owns demo configuration/action support, server/shared endpoints, minimal
   inbox/task inspection UI, integration/browser checks, documentation and GitHub.
5. Independently review trust boundaries, restart/concurrency behavior and all
   acceptance criteria before counting accepted or merging.

## Contracts and decisions to preserve

Use a bounded discriminated union of strict objects for send_message,
delegate_task, request_information, request_review, submit_result,
request_revision, complete_task, emit_output, request_approval and
escalate_to_human. Add acknowledge_task, report_progress and fail_task for explicit
required lifecycle operations. Never accept authoritative sender/run/session,
timestamps, verdict, revision count, message IDs or approval state from actions.

Delegate fields: recipientNodeId, objective, requirements, acceptanceCriteria,
optional parentTaskId. Engine derives stable task IDs from job/action position.
Task actions accept optional taskId: omission resolves only the current durable
activation task, never a session's latest task. Submit/review/fail/progress require
the assignee; acceptance/revision require the original requester. Review authority
cannot be assigned by message text. Parent relationships, artifacts and identities
must remain within the run and authorized context.

Activation groups include node, correlation and task. Invocation receives an
immutable currentTask plus ordered inbox records with engine-owned task references.
This permits deterministic demo delegation/review loops without preknown generated
IDs. Legacy result outputs/messages use the same validated effect path.

Persist accepted messages, usage reservations, task changes, inbox assignments,
scheduling and checkpoint writes in the fenced result transaction. Assign inbox
messages to a durable activation, then mark processed only on a successful fenced
result. Failure/recovery cannot lose inbox work. Nonactivating channels never
create triggers, but their messages remain available to a later legitimate turn.

Deduplication compares semantic content and reserves usage once. Inbox order uses
durable per-recipient acceptance sequence, including equal timestamps. Rejection
audits must survive rollback of denied effects; recording just before throwing
inside the same transaction is insufficient. Invalid later actions cannot leave
earlier privileged effects partially applied.

Task transitions are explicit and enforced in repositories. Completed tasks require
requester acceptance. Unresolved delegated tasks/reviews block run completion.
Apply the most restrictive task/agent/run revision bounds; exhaustion produces a
persisted escalation or failure, never another revision activation.

Communication approvals bind the full exact normalized operation. Persist a
continuation and resume it through a fenced internal job without rerunning the
model. Recheck permission/expiry/usage, consume approval and deliver once.
Unresolved `approval:policy` fails closed. Generic approval details confer no tool
or workspace capability; centralized safeguards remain SWARM-016.

## Verification

Cover a complete deterministic assignment → submission → revision → acceptance
loop, arbitrary agent roles, sender/cross-run/reviewer rejection audits, frozen-clock
FIFO, nonactivating messages, restart, concurrent usage limits, duplicate actions,
failed-turn inbox retention, exact revision caps, approval replay/mutation/expiry,
cancellation/stale leases and unresolved-task completion. Run existing regression
suites, types/lint/build and relevant browsers. Distinguish all deterministic
evidence from future live provider integration. Root alone runs package builds
and browser checks; never build during Playwright.
