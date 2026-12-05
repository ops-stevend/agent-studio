# Project documentation

Read [repository instructions](../AGENTS.md), [implementation status](IMPLEMENTATION_STATUS.md),
and the current specification before starting work.

## Product and engineering context

- [Product requirements and release gates](PRODUCT_REQUIREMENTS.md)
- [Architecture](ARCHITECTURE.md)
- [Data model](DATA_MODEL.md)
- [Execution semantics](EXECUTION_SEMANTICS.md)
- [Security and trust model](SECURITY.md)
- [Testing and evidence policy](TESTING.md)
- [Agent Builder guide](AGENT_BUILDER.md)
- [Swarm Studio guide](SWARM_STUDIO.md)
- [Executing swarms and demo configuration](EXECUTING_SWARMS.md)
- [Agent collaboration and review loops](AGENT_COLLABORATION.md)
- [Durable execution decision](adr/0009-durable-execution.md)
- [Durable collaboration decision](adr/0010-durable-collaboration.md)
- [Typed data-flow decisions and limits](adr/0007-typed-dataflow.md)
- [Communication policy and authoritative validation](adr/0008-communication-policy.md)
- [Database backup and recovery](BACKUP_RECOVERY.md)
- [Development, GitHub, and delegation workflow](DEVELOPMENT_WORKFLOW.md)
- [Architecture decision records](adr/README.md)
- [Review and remediation prompts](prompts/README.md)

## Full implementation specifications

These files preserve the supplied implementation prompts. Context documents
summarize shared concerns; they do not replace the full acceptance criteria.

| ID        | Specification                                                               |
| --------- | --------------------------------------------------------------------------- |
| SWARM-000 | [Master instructions](specs/SWARM-000-master-instructions.md)               |
| SWARM-001 | [Repository foundation](specs/SWARM-001-foundation.md)                      |
| SWARM-002 | [Domain model](specs/SWARM-002-domain-model.md)                             |
| SWARM-003 | [Persistence](specs/SWARM-003-persistence.md)                               |
| SWARM-004 | [Application shell](specs/SWARM-004-application-shell.md)                   |
| SWARM-005 | [Agent Builder](specs/SWARM-005-agent-builder.md)                           |
| SWARM-006 | [Visual canvas](specs/SWARM-006-visual-canvas.md)                           |
| SWARM-007 | [Typed connections and control nodes](specs/SWARM-007-typed-connections.md) |
| SWARM-008 | [Communication and validation](specs/SWARM-008-communication-validation.md) |
| SWARM-009 | [Execution engine](specs/SWARM-009-execution-engine.md)                     |
| SWARM-010 | [Agent collaboration](specs/SWARM-010-agent-messaging.md)                   |
| SWARM-011 | [Runtime framework](specs/SWARM-011-runtime-framework.md)                   |
| SWARM-012 | [OpenAI runtime](specs/SWARM-012-openai-runtime.md)                         |
| SWARM-013 | [Codex runtime](specs/SWARM-013-codex-runtime.md)                           |
| SWARM-014 | [Tools and MCP](specs/SWARM-014-tools-and-mcp.md)                           |
| SWARM-015 | [Memory and artifacts](specs/SWARM-015-memory-and-artifacts.md)             |
| SWARM-016 | [Approvals and policy](specs/SWARM-016-approvals-policy.md)                 |
| SWARM-017 | [Mission Control](specs/SWARM-017-mission-control.md)                       |
| SWARM-018 | [Sub-swarms](specs/SWARM-018-sub-swarms.md)                                 |
| SWARM-019 | [Reference templates](specs/SWARM-019-templates.md)                         |
| SWARM-020 | [Release audit](specs/SWARM-020-release.md)                                 |

The repository is the durable handoff. Consult IMPLEMENTATION_STATUS.md for
evidence-backed implementation and independent acceptance status.
