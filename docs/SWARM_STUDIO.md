# Visual Swarm Studio

SWARM-006 is in progress. The current implementation edits persisted swarm
definitions on a React Flow canvas. Verification and independent acceptance are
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

The basic control palette provides **Swarm input**, **Swarm output**, and **End**.
Their inspector supports names and interface-port metadata; End also declares an
outcome. These controls do not execute. Advanced router/join/transform/approval
configuration and connection creation belong to SWARM-007. Imported data and
conversation connections remain visible, inspectable, removable, and preserved
through persistence/export. New connections cannot yet be drawn from handles.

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

The bottom **Design validation** panel shows reference, endpoint, input-default,
limit, and layout diagnostics. Select an applicable diagnostic to inspect its node
or connection. **Validate saved contracts** asks the server to validate the current
submitted design against its stored published agents. Drafts can retain unresolved
references and other semantic errors for repair. Publication requires no current
design errors; missing saved positions are warnings.

These checks do not establish execution readiness. Full typed-connection analysis
arrives in SWARM-007, graph/communication policy validation in SWARM-008, and the
execution engine in SWARM-009. No runtime, tool, conversation, or control executor
is invoked by save, validation, or publication.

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
