# SWARM-008 — Communication Policies and Swarm Validation

## Objective

Implement explicit agent-to-agent communication channels independently of typed data connections.

## Communication channels

Users must be able to configure which agent instances may send messages to which other instances.

Communication permissions are directional and deny-by-default.

Support message types:

- task_assignment
- information_request
- information_response
- status_update
- review_request
- review_feedback
- task_result
- escalation
- error
- conversation

Each channel supports:

- Enabled or disabled state.
- Allowed message types.
- Maximum message size.
- Optional rate or count limit.
- Approval requirement.
- Whether a received message activates the recipient.
- Optional payload schema.

## Visual representation

Provide:

- Data-flow graph mode.
- Communication graph mode.
- Combined graph mode.
- Visually distinct data and communication edges.
- Communication permission matrix.
- Per-agent incoming and outgoing permissions inspector.

The matrix and graph must edit the same underlying policy.

## Graph validator

Implement authoritative backend validation for:

- Missing node or port references.
- Incompatible data contracts.
- Missing required configuration.
- Invalid runtime selections.
- Unresolved required inputs.
- Missing entry or terminal behavior.
- Invalid communication permissions.
- Unbounded feedback configurations.
- Duplicate identifiers.
- Invalid conditions and transformations.
- Unsupported tool grants.
- Invalid agent version references.

Return structured diagnostics containing severity, code, message and affected entity identifiers.

Provide actionable errors and warnings in the UI. Selecting a diagnostic should focus the associated graph element.

Prevent publishing or executing invalid graphs.

## Security

Data edges authorize only their declared data delivery. They must not implicitly authorize arbitrary conversational messages.

Messages received from agents must be treated as untrusted data and cannot modify permission configuration.

## Acceptance criteria

- A user can independently configure data and conversational relationships.
- A permission matrix accurately reflects directional grants.
- Disabling a channel removes its messaging authorization.
- Backend validation cannot be bypassed by manipulating frontend state.
- Invalid swarms cannot be published or executed.
- Legitimate bounded feedback loops remain valid.
- Validation diagnostics identify affected nodes and connections.

Add comprehensive policy and validator tests.
