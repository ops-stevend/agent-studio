# ADR 0011: Provider-independent runtime adapters

Status: implementation and independent review in progress (SWARM-011).

## Decision

Domain contracts define adapter identity/version, capability metadata, lifecycle,
invocation context, normalized results/events/usage and safe failure categories.
Implementations and discovery live in runtimes. The engine receives full adapters
and owns scheduling, durable session ownership and result authorization. The old
minimal executor is adapted only by an explicit test fixture helper.

The runtime package has browser-safe metadata exports and backend registry/adapter
exports. The public catalog derives executable entries from actual registered
adapters. Configuration-only profiles remain unavailable and cannot override real
adapter schemas, capabilities or versions. Identity, metadata and method references
are pinned at registration; stateful implementation internals remain mutable.

Provider lifecycle work is asynchronous outside database transactions. Version pins,
session bindings, streaming observations and usage writes use a non-completing
fenced lease transaction. Ownership includes runtime ID, adapter version, run and
managed session; historical external IDs cannot move between owners. Stateless
turns create isolated contexts and dispose them. Persistent agents require declared
resumption support and use only their exact stored binding. Expired/invalid refs
cannot silently start another conversation.

Timeout and cancellation cover the complete lifecycle, including session creation,
resumption and disposal. Stale/aborted workers cannot bind sessions or publish
results. Optional native cancellation is distinct from host fencing. Interrupted
external context creation may leave an orphan provider context; exactly-once
external creation is not promised. Disposal warnings retain the producing result
and honest binding status instead of claiming an unconfirmed close.

Streams contain bounded informational events. No partial output or action can route
work. A final result must satisfy strict shape/metadata validation plus existing
port/action/grant checks. Independently valid usage is recorded under the lease
even if the final action proposal is rejected. Unknown usage remains unavailable;
usage reporting does not enable unsupported hard token/monetary caps.

## Consequences

The deterministic demo now implements the same full adapter contract as future
providers. It supports informational streams and cancellation, has no persistent
provider conversation, and reports no invented token/cost values. Shared contract
tests also use a controlled persistent adapter with actual retained fixture state.
Engine compatibility exports preserve old demo/error import paths temporarily.

No provider SDK, workspace executor or external tool integration is added here.
Public capability notices guide configuration without implying those later
permissions exist. SDK-specific APIs and live verification remain SWARM-012/013.
