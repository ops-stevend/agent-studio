# SWARM-006 — Visual Swarm Studio Canvas

## Objective

Implement a visual swarm designer using React Flow.

The designer must enable users to assemble reusable agent definitions into collaborative teams.

## Workspace layout

- Left panel: searchable agent and control-node library.
- Center: interactive graphical canvas.
- Right panel: selected node or connection inspector.
- Bottom: validation and execution console.
- Top: swarm name, version, save, publish and execution actions.

## Canvas functionality

Implement:

- Drag agents from the library onto the canvas.
- Instantiate multiple copies of the same agent definition.
- Select, move, duplicate and remove nodes.
- Multi-select nodes.
- Pan and zoom.
- Fit to view.
- Minimap.
- Grid snapping.
- Undo and redo.
- Keyboard shortcuts.
- Copy and paste nodes with their applicable internal connections.
- Persist node positions and viewport.

## Custom agent nodes

Display:

- Agent name and icon.
- Runtime.
- Named input and output handles.
- Port type indicators.
- Configuration status.
- Definition version.
- Execution status when applicable.

Each port must have a distinct React Flow handle using its stable identifier.

## Instance inspector

Support instance name changes and approved configuration overrides without modifying the reusable agent definition.

Expose navigation to the original Agent Builder.

Provide explicit upgrade controls for instances referencing older agent versions.

## Swarm Library

Implement swarm creation, duplication, editing, archival, version history, import and export.

## Persistence

Persist the complete graph, layout and instance configuration through backend APIs.

Support autosave with visible saving, saved and conflict states.

## Acceptance criteria

- Agents can be added visually from the library.
- Multiple instances of the same agent operate independently.
- Node positioning and graph configuration survive reload.
- Undo and redo behave consistently.
- Graph selection and inspector state are synchronized.
- Updating a reusable agent does not silently mutate an existing swarm.
- Export and import round-trip the graph.
- The canvas is usable with at least 50 nodes.

Add automated browser tests covering core editing operations.
