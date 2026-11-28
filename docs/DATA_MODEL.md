# Data model

Status: requirements only; schemas and database are not implemented.

SWARM-002 will define AgentDefinition, PortDefinition, SwarmDefinition,
AgentInstance, DataConnection, CommunicationChannel, SwarmRun, AgentSession,
AgentTurn, Task, MessageEnvelope, Artifact, ApprovalRequest, ToolInvocation,
ExecutionEvent, and UsageRecord.

Separate reusable definitions, graph instances, and runtime sessions. Published
versions are immutable; runs pin exact swarm and agent versions. Draft writes use
optimistic concurrency. Archival preserves historical execution references.

Ports have stable identifiers and JSON Schema contracts. Messages have unique,
correlation, causation, and run identifiers plus authenticated sender and recipient
identities. Large payloads and files use validated artifact references.

SWARM-003 will add SQLite/Drizzle migrations and repositories, foreign keys, WAL,
busy timeout, UTC timestamps, transactional writes, durable jobs, append-only events,
indexes, and cursor pagination. Secrets use credential references.

Backup and migration procedures will be documented and tested with the persistence
implementation. No database exists to back up at this stage.
