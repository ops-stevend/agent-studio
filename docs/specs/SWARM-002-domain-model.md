# SWARM-002 — Universal Agent and Swarm Domain Model

## Objective

Implement the provider-independent domain model for Swarm Studio.

The domain model must represent arbitrary agents without requiring domain-specific source code.

## Required entities

### AgentDefinition

Include:

- Stable unique identifier.
- Immutable published version identifier.
- Name, description, icon and tags.
- System instructions.
- Runtime configuration.
- Input port definitions.
- Output port definitions.
- Tool grants.
- Memory policy.
- Activation policy.
- Execution limits.
- Lifecycle configuration.
- Creation and modification metadata.

Separate reusable definitions from instantiated agents and active execution sessions.

### PortDefinition

Include:

- Stable port identifier.
- Name and description.
- Direction: input or output.
- JSON Schema data contract.
- Required or optional status.
- Default value where applicable.
- Cardinality.
- Sensitivity classification.
- Optional semantic artifact type.

Support text, Markdown, number, Boolean, JSON objects, arrays, file references, images, email drafts, Git diffs and arbitrary user-defined schemas.

Represent files and large artifacts by validated references rather than embedding uncontrolled binary data into messages.

### SwarmDefinition

Include:

- Unique identifier.
- Name and description.
- Draft and published version state.
- Agent node instances.
- Control node instances.
- Data connections.
- Communication permissions.
- Exposed swarm inputs and outputs.
- Execution policy.
- Canvas layout metadata.

### AgentInstance

Reference an immutable agent definition version and contain instance-specific configuration overrides.

### DataConnection

Represent a directional connection between an output port on one node and an input port on another node.

Include delivery and activation semantics.

### CommunicationChannel

Represent a directional permission between two instantiated agents.

Include allowed message types, message limits and optional approval requirements.

### Execution entities

Define:

- SwarmRun.
- AgentSession.
- AgentTurn.
- Task.
- MessageEnvelope.
- Artifact.
- ApprovalRequest.
- ToolInvocation.
- ExecutionEvent.
- UsageRecord.

Messages must have unique IDs, correlation IDs, causation IDs, run IDs, sender and recipient identities, message type, timestamps and validated payloads.

Define agent and run lifecycle states with explicit legal transitions.

## Design requirements

- Keep runtime-specific configuration isolated.
- Separate design-time data from execution-time state.
- Use discriminated unions where appropriate.
- Provide shared schema validation.
- Use versioned serialization formats.
- Prevent mutable definitions from altering active executions.
- Do not embed runtime implementations in the domain package.
- Document invariants and identifier relationships.

## Acceptance criteria

- Domain objects can be created, validated, serialized and deserialized.
- Invalid definitions produce actionable validation errors.
- Agent definitions support entirely custom roles and schemas.
- Directional data connections and communication permissions are distinct.
- Illegal lifecycle transitions are rejected.
- Test fixtures represent engineering, research and email agents using identical core abstractions.

Document the domain model and relevant architectural decisions. Run all verification commands.
