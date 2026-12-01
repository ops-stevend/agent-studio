# ADR0006: Visual canvas projection and serial autosave

Status: implemented for SWARM-006; verification and independent acceptance remain
tracked in `IMPLEMENTATION_STATUS.md` and the milestone review report.

## Context

A visual swarm needs independently editable instances of reusable agents, durable
layout, undo/redo, and responsive autosave. React Flow's node/edge representation
must not become an alternative domain model or silently update immutable pins.
The canvas also precedes typed-connection authoring, full graph policy validation,
and the execution engine.

## Decision

Keep a domain swarm definition as the canonical graph in a dedicated Zustand
editor store. Derive React Flow nodes, handles, and edges from it. Store positions
and viewport under its existing canvas metadata; keep selection, local clipboard,
and bounded undo history transient. Group gesture changes into one undo operation.
Copy/paste remaps graph/connection IDs for internal selected connections while
preserving port IDs and published definition references.

Use `@swarm-studio/shared/swarm-api` for resource/list/history contracts and an
editor projection `{resource, agents, diagnostics}`. Resolve unique exact published
agent pins on the server. Preserve unresolved draft references with diagnostics;
do not substitute current drafts or newer publications. Independently query a
palette containing the latest publication per active owner, including owners with
newer drafts. New instances use their chosen publication; existing instances require
explicit reviewed upgrades, checked for removed referenced ports and invalid
overrides.

Autosave one request at a time with owner-revision compare-and-swap. Capture a
local edit generation with each request and acknowledge only that generation,
retaining later edits for the next request. Pause on conflict or failure. Preserve
local values for export and require explicit reload to discard unsaved changes.
Avoid automatic mutation retries or merges that could overwrite concurrent work.

Use existing SQLite swarm repositories and immutable version storage; no database
migration is required. Save structurally valid drafts even when semantic design
errors remain. Gate publication transactionally on reference/endpoint integrity,
valid defaults, reduced limits, and layout membership. Treat absent positions as
warnings and orphaned positions as errors. Keep design diagnostics distinct from
future full graph compatibility, communication authorization, and run readiness.

Offer only basic swarm input/output/end control authoring in this milestone.
Preserve and display imported data and communication connections independently;
permit inspection/removal while disabling new handle connections. Advanced control
and connection authoring belongs to SWARM-007, full policy validation to SWARM-008,
and deterministic execution to SWARM-009. Display execution as unavailable.

## Alternatives and consequences

Persisting React Flow objects directly would couple durable definitions to a UI
library and duplicate graph truth. Fire-and-forget autosaves could lose later edits
or race revision tokens. Automatically replacing version pins would invalidate
reproducibility. Rejecting unresolved drafts would prevent repair of portable
imports. These approaches were rejected.

The editor can compose and exchange real durable graph configuration while
execution remains absent. Swarm exports preserve references rather than bundling
agent definitions. Imported pins may therefore require repair. Existing history
retains deterministic opaque UUID ordering, not chronological ordering. Browser
and deterministic 50-node checks supply canvas evidence only; they do not measure
agent execution. Exact verification results and acceptance remain separately
recorded in status and review documents.
