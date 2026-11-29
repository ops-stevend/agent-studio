# SWARM-002 completion report

Status: implemented; independent review evidence is in `SWARM-002-review-01.md`.

## Implementation and decisions

Implemented provider-independent strict agent/swarm definitions, draft/published
versions, typed named ports, constrained instances, separate data connections and
communication permissions, seven control-node contracts, all ten execution entity
types, and explicit frozen lifecycle transition tables.

Added bounded synchronous JSON Schema validation, versioned serialization, and
deeply frozen published run snapshots. Snapshots resolve exact agent versions,
validate input defaults, reject unrelated versions, and prevent raised limits.
Draft edits or source object mutation cannot change captured snapshots.

Major files are under `packages/domain/src/`, its five test modules and fixtures,
package configuration/lockfile, DATA_MODEL, execution semantics, ADR0002, README,
testing documentation, and the status tracker. No provider SDK or engine code is
part of this package.

## Verification

| Command          | Result                                                    |
| ---------------- | --------------------------------------------------------- |
| `pnpm lint`      | ESLint and formatting passed                              |
| `pnpm typecheck` | All packages/apps/tooling and domain tests passed         |
| `pnpm test`      | 67 passed, including 43 domain cases                      |
| `pnpm build`     | All workspaces passed                                     |
| Browser E2E      | No browser code changed; existing suite runs in GitHub CI |

Independent review reproduced and corrected three defects: sparse/custom array
prototype bounds bypasses, default expansion producing unreadable serialization,
and async Ajv validators being treated as synchronous success. Regression tests
cover each. TypeScript checks include the domain tests.

## Acceptance criteria

| Criterion                                            | Evidence                                                                                |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Create/validate/serialize/deserialize domain objects | Definition/execution schemas and serialization tests                                    |
| Actionable invalid-definition errors                 | Strict Zod diagnostics plus schema-contract diagnostics and invalid fixture tests       |
| Entirely custom roles/schemas                        | Engineering, research, email, and arbitrary JSON contracts share identical abstractions |
| Data and communication are distinct                  | Separate strict schemas and tests rejecting conflated fields                            |
| Illegal lifecycle transitions rejected               | Explicit matrices and exhaustive transition tests                                       |
| Cross-domain fixtures                                | Definition and serialization fixtures for all three domains                             |

## Limitations and next milestone

Schemas validate shape and local invariants, not sender authentication or database
foreign keys. Actual scheduling, resolved graph authorization, provider execution,
approval replay checks, and artifact access services remain later milestones.
JSON Schema draft2020-12 is the documented dialect; external refs and async schemas
are rejected. Regexes have bounded input sizes but no hard CPU isolation yet.

Next: SWARM-003 persistence, immutable writes, optimistic concurrency, and durable
transaction boundaries. All actual execution remains pending.
