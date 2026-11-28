# SWARM-015 — Memory, Knowledge Hub and Artifact Management

## Objective

Implement persistent context and shared knowledge capabilities for agents and swarms.

## Memory scopes

Support:

1. Stateless — no retained agent conversation between turns.
2. Agent session — persistent context within an agent session.
3. Run memory — information shared within a swarm run.
4. Workspace knowledge — user-managed documents and project context.
5. Explicit reusable agent knowledge.

Do not imply that persistent model context is unlimited.

## Context assembly

Implement a deterministic context assembly service that selects:

- Agent instructions.
- Current task.
- Relevant input values.
- Authorized messages.
- Explicitly assigned knowledge.
- Referenced artifacts.
- Relevant session history.
- Summarized historical context.

Apply configurable context-size limits and record which context sources were included.

Never inject unrelated conversations, secrets or unauthorized project data.

## Memory management

Provide:

- Explicit memory records.
- Metadata and provenance.
- Search and retrieval.
- User inspection.
- Editing and deletion.
- Scope restrictions.
- Optional summarization.
- Retention configuration.

Use SQLite full-text search for V1 where appropriate.

Do not require an external vector database.

## Artifact storage

Support text, Markdown, JSON, email drafts, images, files, Git diffs and test reports.

Artifacts must have:

- Unique ID.
- Producing agent.
- Run and task references.
- MIME type.
- Size and checksum.
- Creation timestamp.
- Access scope.
- Storage location.
- Optional provenance.

Store larger binary content in a controlled local artifact directory.

Provide safe download and preview APIs.

## Knowledge Hub UI

Implement upload, browsing, searching, previewing, tagging and assigning knowledge items to agents and swarms.

Render untrusted Markdown and HTML safely.

## Acceptance criteria

- Persistent agent context is available on later turns.
- Stateless agents do not receive prior agent-session history.
- Authorized agents can access shared knowledge.
- Unauthorized agents cannot access unrelated knowledge or artifacts.
- Artifacts persist across application restarts.
- Users can inspect generated artifacts and provenance.
- Context assembly respects configured limits.
- Memory deletion has documented effects and does not silently corrupt historical run records.

Provide automated access-control and artifact-storage tests.
