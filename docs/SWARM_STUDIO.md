# Visual Swarm Studio

SWARM-007 typed connections and control configuration are in progress. The current
implementation edits persisted swarm definitions on a React Flow canvas.
Verification and independent acceptance are
tracked in [implementation status](IMPLEMENTATION_STATUS.md). This guide describes
the implemented editing workflow; it does not claim agent execution is available.

## Create a visual team

1. Create and publish an agent in the [Agent Builder](AGENT_BUILDER.md).
2. Open **Swarms**, choose **Create swarm**, enter a name, and create the draft.
3. Search the published-agent library on the left. Drag a published agent onto
   the canvas or use its add control. Add the same agent again to create another
   independent instance.
4. Select a node to open its inspector. Drag nodes to arrange the team, then wait
   for **Saved locally** or select **Save now** before leaving.

The palette contains the latest published version of each active agent, including
agents with a newer unpublished draft. An agent that has never been published is
not available for composition. Existing canvas nodes retain their exact version
pin when a new agent version is published.

Nodes show their identity, runtime, published version, configuration status, and
named input/output ports with type indicators. Each port handle uses its stable
port ID. The **Not running** label and **Execution unavailable** badge describe
the current milestone: nodes are configuration instances, not running agents.

## Canvas editing

Select a node to synchronize the inspector with the canvas. Use Shift for multiple
selection; the selection can be moved, duplicated, copied, or removed together.
The minimap and zoom/fit controls help navigate larger graphs. **Snap to grid**
controls positioning. Node positions and the viewport persist in the swarm
definition; UI selection and inspector visibility are editor state.

Undo/redo covers graph edits. A drag gesture is grouped into one history entry.
Copy/paste uses an internal graph clipboard: pasted nodes receive fresh IDs and
offset positions, while their agent-version pins and port IDs remain unchanged.
Only existing connections whose endpoints are both inside the copied selection
are copied, with fresh connection IDs and remapped node endpoints. Removing a
node removes incident connections and affected exposed bindings as well as its
layout entry.

Shortcuts apply outside editable text fields:

| Action              | Shortcut                               |
| ------------------- | -------------------------------------- |
| Undo                | Ctrl/Command+Z                         |
| Redo                | Ctrl/Command+Shift+Z or Ctrl/Command+Y |
| Copy selected nodes | Ctrl/Command+C                         |
| Paste nodes         | Ctrl/Command+V                         |
| Duplicate selection | Ctrl/Command+D                         |
| Select all nodes    | Ctrl/Command+A                         |
| Save now            | Ctrl/Command+S                         |
| Remove selection    | Delete or Backspace                    |

## Configure an instance

An agent instance's inspector edits its name, appended instructions, input-default
overrides, and permitted execution-limit overrides. These settings affect that
node only; they do not modify the reusable agent definition. Input-default keys
must identify input ports and values must match their schemas. Finite published
limits may only be reduced, and required cost accounting cannot be weakened.

**Open Agent Builder** navigates to the pinned published definition. To change the
node's version, choose a publication in **Explicit version upgrade**, review its
interface, and confirm **Review and upgrade instance**. The editor blocks an
upgrade that removes referenced ports or invalidates that instance's overrides.
Other instances keep their existing pins. Upgrading is a graph edit and can be
undone.

## Connect typed data ports

Drag from a named output handle to a named input handle. Stable node/port IDs
identify the endpoints. Invalid directions, duplicate endpoints, and known
incompatible types are rejected. Use **Mapped connection** to choose endpoints
and configure a transformation before creating the edge.

Compatibility is deliberately conservative. Primitive types, integer-to-number
widening, finite constants/enums, and simple array/object contracts can often be
checked. Complex schema constraints or uncertain pointer paths can return unknown;
the editor does not claim arbitrary JSON Schema subsumption. Unknown identity
connections require an explicit dynamic-validation choice. An explicit nonidentity
mapping can retain an unknown result with a warning. Known incompatibility is
still rejected in dynamic mode. Every actual payload must be validated against
the target schema before delivery when execution is implemented.

Select an edge to configure delivery timing, target activation, correlation
preservation/new correlation, FIFO/latest queueing, required-input semantics,
static/dynamic validation, optional conditions, and mappings. These policies are
persisted configuration; they do not start a queue or deliver a message yet.
Conditional and feedback edges have distinct labels/styles. Existing conversation
permissions remain separate, inspectable, removable records; a data connection
does not grant conversational access.

Conditions use `exists`, `equals`, `boolean`, `gt`, `gte`, `lt`, or `lte` with a JSON
Pointer path. For example, `{"op":"gte","path":"/score","value":80}` checks a
numeric score. Paths select own data fields; no JavaScript or shell expression is
evaluated. Mappings are identity, a selected JSON Pointer, or a named object of
selected fields/literals. For example:

```json
{
  "kind": "object",
  "fields": {
    "summary": { "kind": "select", "path": "/report/summary" },
    "source": { "kind": "literal", "value": "research" }
  }
}
```

## Configure deterministic controls and public bindings

All seven control kinds have inspectors for interface ports and their specific
configuration. Port IDs remain stable when renamed.

| Control        | Configuration                                                               |
| -------------- | --------------------------------------------------------------------------- |
| Swarm input    | Named input/output interface ports; public input bindings in Swarm policy   |
| Swarm output   | Named interface ports; public output bindings in Swarm policy               |
| Router         | Ordered declarative routes and optional fallback; first matching route wins |
| Join           | Required correlated inputs, timeout, and fail/partial timeout outcome       |
| Transform      | Deterministic identity, pointer, or object mapping                          |
| Human approval | Prompt, timeout, and reject/fail timeout outcome                            |
| End            | Completed, failed, or cancelled outcome                                     |

Pure data-flow helpers test mapping, conditions, routing, and joins separately from
execution. Join groups are scoped by run, node, and correlation; unrelated groups
are not combined. Human approval configuration does not create a live approval
request or decision. The durable engine and approval service remain later work.

Open **Swarm policy** for completion condition and finite activation/duration caps.
Advanced JSON editors also expose the full execution policy and public input/output
bindings. Input bindings contain a typed `port` and target node/port addresses;
output bindings contain a typed `port` and a source address. These typed bindings
are distinct from conversation permissions. Invalid JSON buffers remain visible
with errors and are not applied to the graph.

Feedback cycles are supported. Default policies already provide finite activation
and duration bounds. Reaching a bound means exhaustion, not successful completion.
For `end_node` completion, the graph needs an End destination/path; for
`outputs_ready`, it needs exposed outputs. Feedback components need enabled paths
to the selected completion destination. `all_terminal` feedback can remain bounded
with a warning because structural analysis cannot prove future successful behavior.

## Saving, conflicts, and validation

Draft edits autosave after a short debounce. The save indicator distinguishes
unsaved changes, saving, saved, conflict, and failure. Requests run one at a time
and use the current owner revision. Edits made while a request is in flight remain
local and are saved by a subsequent request; an older acknowledgment does not
replace them.

A conflict or error pauses autosave. A failed request can be retried with **Save
now**. For a revision conflict, use **Export local JSON** to preserve the local
graph before choosing **Reload saved graph**. Reload explicitly discards unsaved
edits; there is no automatic merge or silent overwrite of another tab's changes.
The local export contains current editor values, including changes not yet saved.

The bottom **Design validation** panel shows reference, endpoint, compatibility,
input-default, limit, completion, feedback, and layout diagnostics. Select an applicable diagnostic to inspect its node
or connection. **Validate saved contracts** asks the server to validate the current
submitted design against its stored published agents. Drafts can retain unresolved
references and other semantic errors for repair. Publication requires no current
design errors; missing saved positions are warnings.

These checks validate design and communication policy; they do not establish
execution readiness. Durable execution arrives in SWARM-009. No runtime, tool, conversation, or control executor
is invoked by save, validation, or publication.

## JSON contract limits

JSON editors and APIs bound depth, size, and value counts. Lossless domain parsing
preserves own payload keys, schema example/default data, and mapping fields,
including prototype-named keys. Actual payload validation checks the original
bounded value; inherited JavaScript prototype members cannot satisfy required
properties.

Named `__proto__` entries in schema-bearing maps such as `properties` are
explicitly unsupported because the compiler cannot reliably preserve their
meaning. This does not prohibit ordinary payload keys named `__proto__`: a
`patternProperties` or `additionalProperties` contract can validate those values.
Invalid declarations return diagnostics rather than silently changing the schema.
Regular expressions still execute synchronously; schema bounds do not isolate CPU
use by hostile patterns.

## Library, versions, and JSON exchange

The Swarm Library supports search, draft/published filters, archived inclusion,
duplicate, archive, published history, and JSON import/export. Use a card's
**History** control to page through publications and open an exact version in
the read-only Studio. Duplicate/import creates a new swarm
owner and draft identity while preserving internal node/port IDs, layout,
connections, bindings, and exact agent pins. Referenced agent definitions are not
embedded in a swarm export; importing on another installation may leave unresolved
pins that must be repaired before publication. Archive preserves published history.

**Publish swarm** first requires saved changes and creates an immutable version.
Published and archived graphs are read-only. **Create new draft** copies a
published graph into an editable draft without changing its historical version.
Version-history APIs use opaque version-ID cursors and lexicographic UUID ordering,
which does not represent publication chronology. Refer to recorded publication
timestamps and exact version IDs when choosing a historical version.

The matching backend exposes `GET /api/swarms/:id/versions` for history and
`GET /api/swarms/:id/editor?versionId=...` for a historical editor projection.
`GET /api/swarms/:id/export?versionId=...` exports an exact publication. The
projection includes unique exact resolved agent versions plus diagnostics; it
never substitutes a newer reusable-agent version for a missing pin.

Save and wait for **Saved locally** before browser back/forward or command-palette
navigation. Those paths bypass the ordinary-link unsaved-change confirmation;
closing or reloading uses the browser warning.

## Directional communication permissions

Choose **Graph mode** to view Data flow, Communication, or Combined. Typed data
edges deliver only their declared values; they never grant conversation access.
Conversation handles appear on agent nodes in Communication/Combined mode.
Controls cannot be conversation recipients or senders.

Open **Permissions** for the directional matrix: a row sends to a column. An
unchecked cell denies messages. Checking Lead → Worker does not grant Worker →
Lead, and new channels initially allow only conversation messages. Re-enabling
an existing channel retains its prior restrictions.

Choose **Configure** in the matrix, select a conversation edge, or use an agent's
incoming/outgoing permissions to open the channel editor. Edit its enabled state,
message types, maximum size/count, optional rate window, approval requirement,
recipient activation and optional payload schema. Select **Apply communication
policy** to apply the staged form; invalid text remains visible for correction.
Disabling retains the configuration; confirmed removal deletes the channel and
denies that direction. All views share undo, autosave and version history.

Use **Swarm policy** to open the completion, budget and public-interface editor.
Click a validation diagnostic to select its affected node, edge or public-binding
endpoints. Required typed inputs need a default, public input or valid enabled data
connection. Conversation permission cannot fill those typed inputs. Save and repair
errors before publishing. Registered runtime metadata may be valid while actual
execution is unavailable; no live messages are delivered by this design editor.
