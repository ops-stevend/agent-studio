# ADR0008: Directional communication policy and authoritative design validation

Status: implemented for SWARM-008; final verification and acceptance are tracked
separately in `IMPLEMENTATION_STATUS.md` and milestone review reports.

## Context

Agents need independently configurable typed data delivery and conversational
relationships. A model-provided sender, approval flag, or policy claim cannot
establish execution authority. The visual graph and permission matrix need one
persisted directional policy, while backend publication checks must remain
independent of frontend state. Durable scheduling, messaging, and approval
operations are later milestones.

## Decision

Keep communication channels separate from data connections. Require exactly one
explicit enabled channel from sender node to recipient node; deny missing,
reverse-only, disabled, or ambiguous directional grants. Graph, matrix, and agent
inspectors edit the same channel records. Communication never supplies a required
typed input or authorizes tools merely by existing.

Implement `evaluateCommunication` as a pure engine function with untrusted candidate
data and engine-resolved trusted inputs. Channels come from the immutable swarm
version pinned by the run. Trusted context contains authenticated sender identity,
current session roster, injected time, scoped usage, approval policy resolution,
and approval-service snapshots. Runtime shape checks reject malformed context but
do not authenticate its provenance. Model output, incoming messages, and frontend
state must never supply these trusted policy fields.

Authenticate both participants against exact run/node/session identities. Validate
a pending, unprocessed envelope and its declared message type. Bound the entire
normalized compact UTF-8 JSON envelope by channel size and the general 1 MiB
resource cap. Validate optional payload schemas against the actual bounded value,
without coercion, key removal, or loss of legitimate own JSON properties.

Scope cumulative accepted/reserved usage to run and channel across replacement
sessions. Rate limits use the injected-time sliding interval
`(nowMs - windowMs, nowMs]`. Reject malformed or mismatched usage and future
timestamps. Complete relevant history is a trusted caller obligation; the pure
function does not increment counters or establish snapshot freshness.

Require explicit trusted resolution for `approval: policy`; unresolved policy
fails closed. Required approvals must be approved, unexpired, unconsumed, and
bound to the entire operation: immutable swarm reference, full normalized channel
policy, and full normalized envelope. Compare exact JSON structure with ordered
arrays and order-independent object keys. An approval Boolean, content claim, or
unrelated operation cannot bypass permission. Shape validation is not proof of a
human decision; approval snapshots require a trusted service origin.

Return the validated operation and proposed usage, approval-consumption, and
recipient-activation effects. Do not write messages, enqueue work, consume
approvals, or invoke agents. Future SWARM-009/010/016 services must atomically
recheck and reserve usage, consume the exact approval where required, persist the
message, and record scheduling decisions before delivery. Reused snapshots do not
prevent concurrent oversubscription or replay.

Make publication validation authoritative on the backend using stored exact agent
versions and registered capability metadata. Validate references, contracts,
configuration, grants, input sources, entry/completion structure, and bounded
feedback across activation relationships. Return structured diagnostics with
affected entity identifiers for editor focus. Preserve bounded feedback rather
than imposing a DAG; structural readiness is not proof of successful termination.

Distinguish valid registered metadata from available execution. Unregistered or
invalid capabilities block design publication; registered unavailable executors
remain visible warnings. Publication creates an immutable definition version and
confers no invocation authority. A future execution boundary must revalidate the
pinned graph, actual inputs, available executors, credentials, grants, budgets, and
approvals. SWARM-008 exposes no run-start endpoint.

## Alternatives and consequences

Combining data edges and conversational grants would silently broaden permissions.
Merging duplicate channels would make limits and approvals ambiguous. Trusting
frontend diagnostics or model-supplied identity would bypass the authoritative
boundary. Deny-by-default directional policy and server recomputation avoid those
ambiguities while keeping both graph relationships independently editable.

A bare approved flag would not bind a reviewed action to its content. Exact
operation binding makes changed recipients, sessions, payloads, policies, and
version pins require a new approval. Atomic consumption still belongs in the
future durable service; a pure test cannot demonstrate operational replay
prevention.

Rejecting all designs until provider executors ship would prevent useful versioned
authoring. Treating metadata registration as execution readiness would make a
false runtime claim. Separate design errors, visible availability warnings, and
future execution checks preserve both authoring and authorization requirements.

The pure implementation enables deterministic adversarial tests without a mock
production message bus. It deliberately leaves durable ordering, audit, inbox
recovery, session activation, approval authentication, and concurrent reservations
to later milestones. Synchronous JSON Schema regular expressions also retain the
existing CPU-isolation limitation. No database migration is needed for channels
already represented in definition JSON.
