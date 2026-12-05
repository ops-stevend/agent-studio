# Execution semantics

Status: lifecycle and execution-record contracts are implemented in SWARM-002.
SWARM-007 adds tested pure data-flow operators and design-time connection checks.
SWARM-008 adds pure communication policy and authoritative graph/design validation.
Durable orchestration, runtime invocation, and operational control execution remain
future work in SWARM-009 onward. Milestone acceptance is tracked separately in
`IMPLEMENTATION_STATUS.md` and independent review reports.

Use durable event-driven orchestration supporting branching, concurrent agents,
correlated inputs, persistent conversations, and bounded review cycles. Do not
restrict the graph to a DAG. Data delivery and conversation authorization are
separate mechanisms.

Runs pin immutable published configurations. Validate graphs and inputs before
enqueueing work, and validate runtime results and actions before routing them.
Serialize turns within an agent session by default while permitting independent
agents to run concurrently. Persist messages and scheduling decisions transactionally.

The single-host queue needs leases, heartbeats, stale lease detection, idempotency,
bounded retries, fair scheduling, cancellation, and global/per-run concurrency limits.
Input bundles must preserve correlation. Completion requires declared terminal
conditions and no remaining required queued or active work. Waiting or stalled work
must not be reported as success.

Persist legal lifecycle transitions. Pause, resume, cancellation, waiting,
interruption, and failure require explicit semantics. Recover internal state after
restart; uncertain external operations require reconciliation rather than blind
repetition. Do not promise exactly-once external side effects.

Detailed state machines and transactional boundaries will be specified and tested
in SWARM-002, SWARM-003, and SWARM-009–011 before implementation claims.

SWARM-002 exports frozen run, agent-session, and turn transition tables from
`packages/domain/src/lifecycle.ts`. Runs distinguish created, queued, running,
pausing, paused, waiting for input/approval, cancelling, cancelled, completed,
failed, and interrupted. Sessions persist across individual completed turns.
Terminal states have no outgoing transitions. Interrupted runs can be queued for
explicit recovery; interrupted turns require reconciliation before completion,
failure, or cancellation. These helpers validate state changes but do not yet
schedule work, establish external outcomes, or persist transitions.

## Typed delivery and deterministic projection

`packages/engine/src/flow-operators.ts` provides pure JSON Pointer selection,
conditions, mappings, router selection, connection projection, and a serializable
join reducer. These functions return structured diagnostics and fresh results;
they do not read a clock, generate IDs, write jobs, invoke agents, or authorize
operations. Callers must supply the immutable definitions pinned by their run.

Pointers follow RFC6901, including the empty root pointer and escaped property
names. They select own properties only. Missing data differs from an explicit JSON
null. Numeric comparisons and Boolean conditions do not coerce values. Equality
compares JSON structure, with ordered arrays and order-independent object keys.
Mappings declare identity, pointer selection, or object fields containing selected
or literal JSON. A missing selection fails explicitly; it never inserts undefined.
There is no expression, JavaScript, shell, or prototype-chain evaluation.

Routers evaluate declared routes in order and choose the first match, otherwise
the explicit fallback. No match without a fallback returns no selected output.
The selected input and output contracts are validated. When a router has multiple
inputs, callers must identify the input port rather than relying on an implicit
choice. Router selection does not enqueue work.

An active connection validates the original source payload, evaluates its condition,
applies its mapping, then validates the mapped target payload. A false condition or
disabled connection produces a skipped projection. Invalid definitions and port
directions are rejected. Delivery timing, activation, correlation preservation or
replacement, FIFO/latest selection, and required-delivery declarations remain
configuration for the later scheduler to enforce. Pure projection neither creates
a correlation ID nor grants conversational permission.

Static schema compatibility has three results: compatible, incompatible, or unknown.
It reasons conservatively about a supported subset rather than claiming arbitrary
JSON Schema subsumption. Known incompatibility blocks publication even when dynamic
validation is selected. Unknown identity compatibility requires the persisted
`validationMode: dynamic` choice; an explicit mapping can retain an unknown result
with a warning. Every delivered payload still requires runtime validation,
including connections classified statically compatible.

Plain JSON is bounded before recursive parsing and traversal. Operators preserve
own JSON keys, including prototype-named data, without invoking setters or
traversing inherited properties. Payload validation uses the actual bounded value,
without coercion, inserted defaults, or removed properties; inherited members
cannot satisfy required fields. The current Ajv compiler does not safely support
a named `__proto__` schema-map entry, so that declaration is rejected explicitly;
a supported pattern or additional-properties schema can validate such data keys.
Existing synchronous regular-expression validation has no hard CPU isolation.

## Correlated join reduction

A join state belongs to exactly one `(runId, nodeId, correlationId)` tuple. Its
serializable record contains opening/update times, input bundles, and a collecting,
emitted, or timed-out status. Cross-run, cross-node, or cross-correlation deliveries
fail without changing the state. Reloaded records are checked against the supplied
join configuration before use.

Each input bundle stores a port ID and a list of payload values. Delivery cardinality
is distinct from an array-valued payload. A cardinality-one input rejects a second
arrival for the same group; a cardinality-many input accumulates bounded arrivals.
After at least one accepted delivery, a group emits once all required ports have
values. An absent optional port is omitted, while an explicit null counts as a
value only when its schema permits null. The reducer does not insert port defaults;
future input assembly must supply any chosen default explicitly.

Callers inject monotonic, nonnegative integer time. At the exact timeout deadline,
the reducer either returns a terminal failure effect or emits a partial bundle,
according to the control configuration. Effects identify missing required port IDs.
A late arrival cannot complete an expired group. Already emitted or timed-out
groups reject further reduction. Results and emitted bundles do not share mutable
payload references with their inputs or each other.

Join accumulation defaults to at most 1,000 values and 4 MiB of serialized state, with
the shared JSON depth/value limits also enforced. Custom limits cannot exceed 4 MiB
or 20,000 arrivals; the whole-record JSON value limit can reject accumulation earlier.
Individual payloads remain subject to 1 MiB validation bounds.
Clock-only updates are checked against the state byte budget as well. Rejection
does not mutate the prior record. These are pure reductions, not a durable queue:
SWARM-009 must partition groups, select queued deliveries, deduplicate arrivals,
persist records and timeout decisions, and commit emissions transactionally.

## Feedback and completion

Enabled data edges may contain cycles, including self-loops. Design validation
identifies feedback components and checks configured End/output completion paths.
Finite positive activation and duration bounds are required by the domain policy;
omitted values receive the existing bounded defaults. Reachability and bounds do
not prove that a condition will eventually succeed or that an agent will terminate.
The design validator therefore retains warnings where successful completion cannot
be established structurally.

The future scheduler must report bound exhaustion as failure, and surface stalled
required work as waiting or failure according to policy. Exhausting a cap, reaching
a join timeout, or draining one queue must not manufacture successful run
completion. Human Approval and End controls remain declarative configuration until
their operational lifecycle and authorization are implemented.

## Directional communication evaluation

`evaluateCommunication(channels, candidate, context)` evaluates a proposed message
without reading a clock or writing state. The caller supplies channel definitions
from the run's immutable swarm pin and trusted context resolved by the engine:
run and swarm references, authenticated sender, current session roster, injected
nonnegative integer time, usage snapshot, policy approval resolution, and any
operation-bound approval snapshot. Candidate envelope data is untrusted. Context
shape validation does not authenticate the caller or a human approval decision.

The envelope's sender must exactly match the authenticated run/node/session
identity. Both participants must match the authoritative roster in that run.
Only agent-to-agent pending, unprocessed envelopes are accepted by this helper.
Exactly one sender-node to recipient-node channel must exist and be enabled;
reverse grants, absent grants, duplicate grants, and data connections provide no
permission. All ten domain message types require an explicit allowed-type grant.

The channel byte limit covers the whole normalized envelope, serialized as compact
UTF-8 JSON, including envelope metadata and JSON escaping. The general candidate
resource cap remains 1 MiB. Optional payload schemas validate the actual bounded
payload without coercion or key removal. The resulting operation retains own
payload properties, including prototype-named data, and is the exact envelope a
future caller must persist rather than independently normalizing it again.

Usage is scoped to `(runId, channelId)`, across session replacements. Cumulative
accepted/reserved sends must remain below `maxMessages` before accepting a new
send. Rate limits count accepted/reserved timestamps in the sliding interval
`(nowMs - windowMs, nowMs]`; a timestamp at the lower boundary has expired, while
one at the current time counts. Duplicate timestamps represent separate sends.
The trusted caller must supply complete relevant history. Invalid counters,
future timestamps, mismatched scope, or malformed snapshots deny evaluation.
The function neither increments counters nor updates its input snapshot.

For `approval: always`, approval is required. For `approval: policy`, a trusted
resolution must explicitly say required or not required; an unresolved policy
denies. A missing required approval produces `approval_required` with the full
reviewable operation. An existing approval must have approved state, no expiry
at or before injected time, and the exact same operation. The operation includes
the immutable swarm reference, complete channel policy, and complete normalized
message. Object-key order is irrelevant; payload content and every envelope
field remain bound. Consumed, rejected, pending, expired, or mismatched approvals
do not authorize a send.

An authorized result contains that operation, the channel's `activatesRecipient`
flag, and effects proposing acceptance recording and any approval consumption.
The flag is scheduling configuration, not an activation event. Disabled activation
must not create recipient work. Permission evaluation does not deliver messages,
create inboxes, deduplicate sends, consume approvals, or prove completion.
SWARM-009/010/016 must recheck current authoritative state and atomically reserve
usage, consume exact approvals, persist messages, and record scheduling decisions
before delivery. Reusing a snapshot is not replay protection or a concurrency
guarantee. Delivery audit, inbox recovery, durable ordering, and provider execution
remain future services.

## Publication and execution readiness

The backend recomputes design diagnostics from stored exact agent pins and
registered runtime/tool metadata instead of accepting frontend validation claims.
Diagnostics carry severity, code, message, path, and affected entity identifiers
so the editor can focus the relevant node, port, binding, or connection. Invalid
configuration, missing references, unsupported grants, missing required input
sources, and invalid entry/completion or activation structure block publication.
Data and communication activation arcs participate in bounded feedback analysis;
communication alone cannot satisfy a typed input requirement.

Registered capability metadata can support a publishable design while its executor
is unavailable. That condition remains visible as a warning and does not establish
run readiness. Publishing is versioning, not execution authorization. A future
run-start boundary must validate the pinned graph, actual inputs and executor
availability, then enforce credential access, grants, budgets, and approvals.
There is no run-start endpoint or durable scheduler in SWARM-008. Structural
readiness and finite feedback limits still do not prove successful termination.

## SWARM-009 implementation

The durable engine and demo executor are implemented and independently accepted. See
[ADR0009](adr/0009-durable-execution.md) for transaction, lease, readiness,
wall-time duration, recovery, and completion decisions, and the
[execution guide](EXECUTING_SWARMS.md) for the current operational surface.
Earlier sections distinguish the pure SWARM-007/008 foundations from this new
runtime layer. Final acceptance is evidence-backed in implementation status.

## SWARM-010 collaboration semantics

Task activations group node, correlation and task. Omitted action task IDs resolve
only the current activation, never the session's most recently handled task.
Fresh explicit task triggers materialize configured typed defaults into that
exact group; unrelated pending values cannot satisfy it. Passive startup defaults
are readiness configuration rather than an unscheduled work obligation.
Inbox assignment is durable and processing occurs only with a successful fenced
result or validated operator reconciliation. Denials preserve audit records outside
rolled-back effects. Review revisions increment exactly once and remain bounded.
Unresolved tasks and approval continuations prevent false completion. See
[ADR0010](adr/0010-durable-collaboration.md) for the persistence and approval design.
