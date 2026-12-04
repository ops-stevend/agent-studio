# SWARM-008 implementation plan

Add explicit directional conversation policy independently of typed data flow,
and complete authoritative design validation before durable execution begins.

## Ownership

- Fresh validator agent: shared diagnostics/validator; shared server catalog,
  agent/swarm API wiring, authoritative publication and adversarial tests.
- Fresh communication-policy agent: pure engine authorization, exact trusted
  identity/roster, byte/schema/count/rate checks, operation-bound approval and tests.
- Fresh UI agent: channel helpers, matrix, staged channel editor, incoming/outgoing
  inspector, styles and component tests.
- Lead: canvas modes/handles/channel creation and selection, diagnostics focus,
  package integration, full browser verification, docs/review and GitHub delivery.

## Decisions

Canonical channels live in the swarm definition. A missing or disabled directional
channel denies messages; data edges never imply permission. New explicit grants
allow only conversation by default. Re-enabling preserves configured restrictions.
Graph/matrix/inspectors edit one store and therefore share undo/autosave/history.
Controls cannot be conversational endpoints. Conversation handles use their
reserved namespace and remain distinct from typed port handles.

Pure authorization accepts untrusted candidate data separately from trusted
engine context/pinned channels. Compare authenticated run/node/session identities,
roster membership, message type and exact UTF-8 envelope bytes. Usage/clock and
approval records come from trusted future services. Approval binds the entire
operation; Boolean approval is inadequate. Return effects only: atomic reservation,
consumption and durable message delivery belong to009/010/016.

The server supplies its authoritative runtime/tool/reference catalog when resolving
immutable agent versions. Registered custom metadata can publish even while
execution is unavailable; unknown/unsupported selections are actionable errors.
Typed required inputs need valid defaults, instance defaults, public input or
valid enabled data delivery. Conversation never supplies typed inputs. Detect
unseeded feedback, missing entry/completion and control/public binding contracts;
retain legitimate seeded bounded cycles. Do not equate finite caps with success.

Add entity-rich diagnostics and focus their graph elements. Drafts remain repairable;
invalid definitions cannot publish. No execution endpoint exists yet; the reusable
validation gate must also be called when009 introduces execution. Do not claim live
messaging, runtime execution or durable approval enforcement at this milestone.

## Verification

Policy adversarial tests for all message types, direction/disable/default deny,
identity/session/run spoofing, schema/UTF-8 size, counts/rates/clock, exact approvals,
prototype keys and no mutation. Validator bypass/publication tests, required-input
and catalog cases, seeded loops, rich entity diagnostics. Browser matrix/graph
synchronization, modes, channel editing/reload and diagnostic focus. Run full suite,
inspect screenshots, independent review, passing CI, merge and branch cleanup.
