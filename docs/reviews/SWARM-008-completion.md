# SWARM-008 completion report

Status: independently **ACCEPTED** for design-time communication and validation.
The implementation checkpoint passes GitHub CI; final documentation CI and merge
remain delivery gates.

## Implementation and decisions

Added Data, Communication and Combined graph modes, agent-only conversation
handles, a directional permission matrix, incoming/outgoing inspectors and a full
staged channel editor. All views edit the same versioned communicationChannels
store through history/autosave. Missing/disabled channels deny access. Re-enabling
preserves restrictions; removal asks for confirmation. Data edges confer no
conversation permission. The Swarm policy editor now has a functional opener.

Pure authorization validates authenticated run/node/session identity and roster,
direction, enabled grants, all message types, normalized UTF-8 envelope bytes,
payload schemas, counts, sliding rate windows and exact-operation approvals. Its
clock, pinned policy, roster, usage and approval records are trusted engine inputs,
never model-supplied authority. It returns validated operation/effects without
performing delivery or claiming atomic consumption. Future009/010/016 services
must reserve usage, consume approval and persist messages transactionally.

Both server APIs share one authoritative metadata catalog. Swarm publication
re-resolves exact stored agent versions and checks runtime/tool/reference
configuration, typed required inputs, controls/public bindings, activation seeds,
completion reachability, channel endpoints, and bounded feedback. Registered custom
metadata can publish with an explicit execution-unavailable warning; it does not
claim an executor exists. Incomplete semantic drafts remain editable; invalid
stored definitions cannot bypass the publication transaction.

Diagnostics identify nodes, ports, connections, channels and public bindings.
Selecting one focuses its graph elements. Server results bind to the exact editor
snapshot, discarding stale responses and preventing repaired errors from returning
after publication resets local generations.

Major files: shared swarm validation/contracts; server catalog/API integration;
engine communication policy; Studio graph modes/focus/handles, communication
helpers/matrix/editor/inspectors; tests and ADR0008.

## Verification

| Check                                        | Result                                                            |
| -------------------------------------------- | ----------------------------------------------------------------- |
| Exact-checkpoint full unit/integration suite | 257 tests across33files passed22.69s                              |
| Full strict types                            | Passed; also verified in exact-checkpoint CI                      |
| ESLint/Prettier                              | Passed                                                            |
| Production build                             | Passed; initial shell495.69KB / Studio317.44KB before compression |
| Isolated full Chromium suite                 | 17 cases passed; CLI reports1.0m                                  |
| Independent final focused checks             | 19 tests across3files passed1.83s                                 |
| GitHub implementation CI                     | Both runs47280300560 and47280199101 passed                        |

Browser checks prove matrix/graph independence from typed edges, one-way grants,
all-field Apply, mode switching, persistence, disable behavior and the policy
opener. Another case explicitly validates a missing input, focuses its node,
repairs defaults, publishes and checks that errors stay cleared. Earlier agent,
canvas, feedback, immutable version and50-node scenarios still pass.

Independent review found unreachable End/output sources accepted despite an
unactivated message-only predecessor (R1), and binding-only diagnostics that did
not focus nodes (R2). Actual seed reachability and binding endpoint resolution now
have shared, real API publish, helper and browser regressions. Both findings are
closed. Tests distinguish real SQLite/browser behavior from controlled component
responses. No live provider execution is represented.

Visual evidence: [combined communication graph](assets/swarm-008-communication-policy.png).
Independent screenshot inspection confirms distinct solid data and dashed disabled
conversation edges, persisted state and explicit execution warnings without overflow.

## Acceptance and limitations

All seven design-time criteria have evidence: independent relationships, accurate
directional matrix, disabled-channel denial, authoritative backend rejection,
invalid publication prevention, valid seeded bounded feedback, and entity-focused
diagnostics. No execution endpoint exists yet;009 must invoke and reverify the
reusable validation gate before creating execution state. No durable message bus,
approval service or AI runtime execution is claimed at this milestone.

Existing unsaved browser-history/command navigation and regex CPU-isolation limits
remain documented. Provider/tool credentials and executable adapters are later
milestones. The dependency bundler directive warning remains visible.

Next: SWARM-009 durable event-driven execution engine.
