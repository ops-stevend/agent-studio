# SWARM-005 — Custom Agent Builder and Agent Library

## Objective

Implement a fully functional custom Agent Builder and reusable Agent Library.

## Agent Library

Support:

- Create agent.
- Search and filter agents.
- View agent details.
- Duplicate agent.
- Edit draft.
- Publish version.
- View revision history.
- Archive agent.
- Import and export agent JSON.

## Agent Builder

Implement a tabbed editor with the following sections.

### Identity

- Agent name.
- Description.
- Icon.
- Tags.
- System instructions.
- Optional role and responsibility description.

### Runtime

- Runtime provider selection.
- Model identifier.
- Reasoning configuration where supported.
- Runtime-specific configuration.
- Credential reference.
- Working environment.
- Timeout.

Runtime fields must be driven by supported runtime capabilities and configuration schemas.

### Inputs and outputs

Allow users to create, rename, reorder and remove ports.

For each port, configure:

- Stable ID.
- Name.
- Description.
- Data type.
- Required or optional.
- Default value.
- Cardinality.
- JSON Schema.
- Sensitivity classification.

Provide a simple schema editor for common data types and an advanced JSON Schema editor.

Validate schemas and example payloads.

### Tools

Allow users to grant or revoke available registered tools and configure approval policies.

### Behavior

Configure:

- Manual or message-based activation.
- Stateless or persistent sessions.
- Memory configuration.
- Maximum turns.
- Maximum messages.
- Maximum execution duration.
- Token and cost limits where measurable.
- Retry behavior.
- Error handling.

## Preview

Show a live node preview displaying the agent's identity, runtime and named input/output ports.

## Backend

Implement agent CRUD, validation, versioning, import and export APIs.

## Acceptance criteria

- A user can create an entirely custom agent from an empty definition.
- A user can configure arbitrary typed ports.
- Invalid JSON Schemas and duplicate port names are rejected.
- Renaming a port preserves its stable ID.
- Agent configurations persist after reload.
- Published versions are immutable.
- Agents can be duplicated and versioned.
- JSON export and import preserve configuration without including secrets.
- Engineering, research, email and QA agents can be created using this same editor.

Implement automated tests and browser end-to-end coverage.
