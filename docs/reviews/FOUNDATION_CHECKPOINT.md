# Foundation checkpoint: SWARM-001–003

Decision: proceed to SWARM-004 after the SWARM-003 pull request passes CI and merges.
This is an architecture checkpoint, not a V1 release claim.

- SWARM-001 has a working local frontend/backend, strict tooling, CI, real browser
  health verification, and independent acceptance.
- SWARM-002 has universal, provider-independent definitions, stable typed ports,
  distinct data/messaging relationships, explicit lifecycle contracts, immutable
  snapshots, and independent acceptance after adversarial validation fixes.
- SWARM-003 makes definitions, exact versions, and execution records durable.
  Its independent review verified transactional rollback, stale writers, history
  guards, relational/JSON pin consistency, and usable backup/recovery commands.

Dependencies follow the intended direction: domain has no database or SDK
dependency; database depends on domain; server hosts the database; future engine,
runtime, and tool packages remain separate. Agent roles remain editable data.
Control-node contracts remain distinct from AI runtime implementations.

The next UI milestone can use actual persisted counts and settings. It must label
future modules accurately and cannot imply that agent execution already exists.

Risks retained for the relevant milestones: synchronous user-schema regexes need
CPU-isolation hardening; runtime/provider capabilities need live verification;
queue claims/leases and uncertain external effects need explicit recovery semantics;
secret values and execution authorization remain outside ordinary configuration
records. These are tracked architectural boundaries, not silently waived requirements.
