# ADR0002: Universal contracts, immutable snapshots, and schema boundaries

Status: accepted for SWARM-002.

## Decision

Separate definitions, graph instances, run sessions, and individual turns. Use
strict Zod discriminated draft/published records, opaque version references, and
provider-independent JSON runtime configuration. Roles are user data. Keep typed
data edges separate from directional conversation permissions.

Represent all seven deterministic control nodes and declarative mappings and
conditions with typed unions. Cycles remain representable. Structural validation
now is separate from resolved graph authorization in SWARM-008 and execution later.

Pin exact published definitions into deep-copied, deeply frozen run snapshots.
Instance overrides have a strict whitelist and cannot increase pinned limits.
Versioned serialization bounds raw, default-expanded, and wrapped records.

Use synchronous draft 2020-12 JSON Schema with Ajv and standard formats. Allow
document-local references only. Reject async schemas before invocation; a Promise
must never be treated as synchronous validation success. Cache at most 64 contracts.
Never coerce, insert defaults into, or remove properties from actual payloads.

## Consequences and limits

Persistence must enforce published immutability and referential integrity. Sender
shape does not authenticate identity. Approval fingerprints are data until a policy
service verifies them. Regex CPU isolation remains a hardening concern: byte,
depth, and value limits do not impose a hard time bound on hostile regexes.

These boundaries avoid claiming that definition validation already implements
scheduling, providers, authorization, or transactional guarantees.
