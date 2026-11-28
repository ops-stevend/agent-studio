# SWARM-018 — Sub-Swarm Composition and Reusable Workflows

## Objective

Allow a published swarm definition to be instantiated as a reusable node within another swarm.

## Sub-swarm interface

A sub-swarm exposes:

- Named typed input ports.
- Named typed output ports.
- Published version identity.
- Configuration parameters.
- Execution policy.
- Completion conditions.

The parent swarm interacts with the public interface, not arbitrary internal nodes.

## Visual designer

Allow users to:

- Add a published swarm from the library onto the canvas.
- Connect exposed ports.
- Configure supported instance overrides.
- Inspect the referenced version.
- Open the internal graph in a separate editor.
- Explicitly upgrade to another version.

Render sub-swarms as visually distinct expandable nodes.

## Execution semantics

When activated, a sub-swarm creates a linked child run.

Implement:

- Input mapping.
- Parent-child execution relationships.
- Output mapping.
- Completion propagation.
- Error propagation.
- Cancellation propagation.
- Approval visibility.
- Usage aggregation.
- Budget inheritance.

Do not double-count child usage when reporting aggregate totals.

Parent agents must not automatically receive permission to communicate with private child agents.

Use explicit exposed interfaces or specifically authorized communication bridges.

## Restrictions

Prevent recursive definition references in V1.

Distinguish definition recursion from permitted bounded execution cycles.

Validate nesting depth.

## Versioning

Parent definitions reference immutable sub-swarm versions.

Changes to a reusable sub-swarm must not silently alter existing parent versions.

## Acceptance criteria

- A published swarm can be added as a node to another swarm.
- Parent input values reach the correct child inputs.
- Child outputs reach the correct parent destinations.
- Nested execution is visible in Mission Control.
- Child failures and approvals are visible to the parent.
- Cancelling a parent propagates to active child runs.
- Recursive swarm definitions are rejected.
- Permissions remain isolated across nested execution boundaries.

Add automated tests for nested execution, versioning, cancellation and isolation.
