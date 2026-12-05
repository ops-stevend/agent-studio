# ADR 0010: Durable agent collaboration

Status: implementation and independent review in progress (SWARM-010).

## Decision

Extend the existing fenced execution engine. Runtime results contain bounded,
strict orchestration proposals; no proposal authenticates its own sender or
grants privileges. The engine derives run/session/node identity, task associations,
message IDs, timestamps, revision increments and verdicts from durable state.
Legacy result outputs/messages remain supported through the same validation path.

Tasks use explicit legal transitions. Assignees acknowledge, report progress and
submit; the original requesting agent accepts or requests revisions. Artifact
references must resolve to permitted records in the same run. Parent references,
requester authority and assignment cannot change through arbitrary result text.
Task, agent and run bounds restrict review cycles; exhaustion produces explicit
failure rather than another activation. Unresolved tasks block run completion.

Each activation binds node, correlation and task. Omitted action task IDs resolve
only the current activation task. A session's most recent task is not authority
for an unrelated activation. Invocation context includes the current durable task
and inbox records with engine-owned task associations.

Inbox acceptance order uses a durable per-recipient sequence, including tied
timestamps. Acceptance history is immutable; message delivery and processing are
tracked separately. Assignment validates run, recipient session, task and
correlation before invocation. Successful fenced result commit marks assigned
messages processed. Failure/recovery preserves or releases assignments safely;
operator-confirmed completion has an explicit validated reconciliation path.
Nonactivating channels persist messages without creating execution triggers.

Denied action effects roll back together. A separate validated rejection audit
survives that rollback. Semantic deduplication excludes mutable delivery metadata,
so retrying a logical send after processing does not conflict or reserve usage
twice. Conflicting content still fails.

Actions form an atomic result batch of independently authorized proposals. An
approval request does not authorize another action in the batch; communication
approval withholds that exact message while unrelated permitted effects may
commit. General executable permission grants remain SWARM-016.

Communication approvals persist the exact normalized operation, fingerprint,
task/session/correlation binding and budget reservation. Operator approval queues
an internal continuation that rechecks authorization and expiry, consumes approval
and delivers once. This does not invoke the model again. Bounded safe retries
recover a crashed continuation; exhaustion fails explicitly. Generic human
requests review information only and cannot execute tools or filesystem changes.

## Consequences

The scheduler and SQLite durability model remain unchanged. Task-aware checkpoints
retain format version 1 with backward-compatible optional fields for older runs.
Full provider adapters and centralized tool/workspace safeguards remain later
milestones. The demo runtime accepts the same action contracts but remains an
explicit simulation, not a claim of AI reasoning or production provider execution.

Final acceptance depends on review and verification evidence, including typed
default readiness, arbitrary-role review loops, authorization audits, ordering,
restarts, approval replay and stale leases.
