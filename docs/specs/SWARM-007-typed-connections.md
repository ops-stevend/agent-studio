# SWARM-007 — Typed Data Connections and Control Nodes

## Objective

Implement configurable, validated data-flow connections between nodes.

## Data connections

Allow users to drag a connection from an output handle to a compatible input handle.

Each connection must reference stable source and target node and port IDs.

Implement connection configuration for:

- Delivery condition.
- Activation behavior.
- Optional JSON Pointer field mapping.
- Correlation behavior.
- Queueing strategy where supported.
- Required input semantics.

Define a conservative compatibility system for supported JSON Schema types.

Do not claim to solve arbitrary JSON Schema subsumption. Where compatibility cannot be determined statically, require explicit mapping or dynamic validation with a visible warning.

Always validate actual payloads at runtime.

## Control nodes

Implement configurable deterministic nodes for:

1. Swarm Input — introduces user or external input.
2. Swarm Output — exposes final results.
3. Router — routes based on explicit conditions.
4. Join — waits for required correlated inputs.
5. Transform — maps or reshapes structured data.
6. Human Approval — pauses a dependent execution.
7. End — marks a terminal outcome.

Define control nodes separately from AI-powered agents.

Implement conditions using a safe declarative expression format. Do not evaluate arbitrary JavaScript or user-supplied shell code.

Support branch conditions such as equality, Boolean checks, numeric comparisons and existence checks.

## Feedback cycles

Allow cycles in the graph.

Do not impose an acyclic workflow model.

Cycles must have bounded execution policies and clear termination conditions.

## Inspector

Provide an editor for each connection and control-node configuration.

Render connection labels and distinguish conditional and feedback paths visually.

## Acceptance criteria

- Compatible output and input ports can connect.
- Invalid direction and known incompatible types are rejected.
- Duplicate connections are prevented.
- Payload transformations are deterministic and testable.
- Conditional routers select the expected outputs.
- Join nodes do not combine unrelated correlation groups.
- Feedback cycles are representable.
- Invalid cycles without required limits produce validation errors.
- Saved connections survive application restart.

Provide unit tests for mappings, conditions and compatibility rules.
