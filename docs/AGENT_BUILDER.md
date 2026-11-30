# Agent Builder and Library

SWARM-005 provides a working editor for reusable agent definitions backed by the
local SQLite database. It supports configuration, validation, versioning, and JSON
exchange. Actual agent execution arrives in later milestones.

## Create and save an agent

1. Open **Agents** and select **Create agent**.
2. In **Identity**, enter a name and system instructions. Add a description, icon,
   tags, and optional role/responsibility text as needed. All roles use this same
   editor; engineering, research, email, and QA are ordinary configurations.
3. Configure **Runtime**, **Ports**, **Tools**, and **Behavior** as needed.
4. Select **Save draft**. New agents receive a new ID and persist in the local
   database. Reloading a saved agent restores its configuration.

Edits remain in the editor until saved. A live node preview shows identity, runtime,
and named input/output ports. Library search and state, tag, and runtime filters
operate on persisted definitions. Use the archived filter to inspect archived items.

## Runtime configuration

The shipped profile is **Custom configuration**, a generic provider-independent
configuration profile. Model identifier, working environment, and persistent-session
fields are configuration metadata. The profile explicitly reports unavailable
execution: no SDK call or provider connection happens when you save or publish.
There is no built-in OpenAI/Codex model list or inferred reasoning support.

An unregistered runtime ID can be retained through advanced configuration. Its JSON
must be valid and bounded. A registered profile validates against its declared JSON
Schema; a reasoning configuration requires a declared reasoning schema. Review
diagnostics before saving or publishing.

Credential and workspace selectors use registered reference metadata. Imported
references that are unavailable locally are retained with warnings. This allows
inspection and repair; it does not make them executable. Credential references are
opaque IDs, not credentials. Protected secret storage is not implemented.

Never paste credentials into instructions, descriptions, or runtime JSON. The
runtime configuration guard rejects conventional inline keys such as `apiKey`,
`token`, `password`, and `privateKey`, including nested objects and arrays. This
is a configuration guard rather than a complete secret detector or a secret store.

## Typed inputs and outputs

Use **Ports** to add inputs/outputs, rename them, change order, or remove them.
Each port has a stable ID shown in the editor; renaming or moving it preserves
that ID. Names must be unique within their direction, and all port IDs must be
unique across the agent.

Choose a common preset or edit advanced JSON Schema directly. Presets cover text,
Markdown, number, Boolean, object, array, artifact reference, image reference,
email draft, Git diff, and custom JSON Schema. Image/artifact references describe
data; they do not upload files or supply an execution tool. Binary content belongs
in managed artifacts when that subsystem is implemented.

Configure required status, description, cardinality, sensitivity, and optional
semantic type. Cardinality describes delivery bundles; an array schema describes
the payload's data structure. Input ports may have defaults, which must match
their schemas. Output defaults are rejected.

Use the example payload control to validate JSON against a port schema. Supported
schemas use JSON Schema draft 2020-12 and document-local references. External
references, asynchronous schemas, invalid schemas, and excessive JSON depth/size
are rejected. Validation does not coerce data or insert payload defaults. A port
schema can legitimately describe properties named `token` or `password`; that is
separate from putting credential material into runtime configuration.

## Tools and behavior

The default tool catalog is empty. No built-in tool executor, MCP connection, or
integration is installed by this milestone. Where a registered descriptor exists,
the editor can grant/revoke its version and configure resource permissions and
approval policy. Unresolved imported grants remain visible for inspection and
revocation, with warnings. A descriptor or saved grant does not authorize invocation.

**Behavior** stores activation, memory/session policy, execution limits, completion,
error handling, and retry configuration for future execution. These are saved
settings; no scheduling, memory processing, budget accounting, or retries run yet.
`maxAttempts` counts the initial attempt: the default 1 means no retry, and the
maximum is 10 total attempts. Initial and maximum delays default to 1,000 and
30,000 ms; each is bounded from 0 to 3,600,000 ms, with maximum at least initial.
Backoff is fixed by default, with exponential also available as configuration.

## Publish, revise, and exchange

**Publish version** locks a saved definition into an immutable version. **History**
opens exact published versions for read-only inspection. Select **Create new draft**
to edit configuration copied from a published version. Historical versions remain
unchanged after later draft edits.

History pages use stable opaque version-ID cursors. UUID ordering is deterministic
pagination, not publication chronology; use the recorded publication timestamp and
exact version ID to identify a version. Existing definitions that lack role/retry
fields receive defaults when parsed, without rewriting stored historical JSON.

Existing-owner changes use an expected revision token. If another tab changes the
agent, a stale save receives a conflict and the editor preserves your values. Copy
the changes you need before reloading the current database revision and reapplying
them.

Ordinary links ask before discarding unsaved edits, and closing/reloading the page
uses the browser's unsaved-change warning. Browser back/forward and command-palette
navigation do not yet have equivalent protection; save before using them.

Library **Duplicate** creates a new draft agent with copied configuration.
**Export** downloads a version-1 `swarm-studio` agent envelope. **Import JSON**
accepts that envelope and creates a new draft with a fresh agent ID; neither
operation overwrites an existing agent. Configuration, including stable port IDs,
is preserved. The browser import limit is 4 MiB. Inspect shared definitions before
importing; unresolved external references may need repair.

**Archive** removes an agent from the active library while preserving published
versions and history. Archived definitions are read-only in the editor. This
milestone does not provide agent execution or a permanent-history deletion workflow.
