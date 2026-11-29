# domain

Provider-independent agent/swarm definitions, ports and graph contracts,
execution entities, lifecycle rules, JSON Schema validation, versioned
serialization, and immutable published run snapshots.

Import public contracts from `@swarm-studio/domain` after building the workspace.
Use `parseEntity` and deserializers at untrusted boundaries; they apply JSON
bounds before recursive schema parsing. `createRunSnapshot` pins exact published
agent versions, validates input defaults and reduced limits, clones input data,
and deeply freezes its result.

No provider SDK, scheduler, database, identity authentication, or tool execution
is included. See `docs/DATA_MODEL.md` for invariants and validation boundaries.
