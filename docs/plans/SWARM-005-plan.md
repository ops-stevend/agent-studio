# SWARM-005 implementation plan

Implement the saved specification through domain/configuration metadata, backend
APIs, the library/editor, and independent end-to-end review. This does not advance
SDK execution or tool invocation ahead of SWARM-011/014.

## Interfaces and ownership

- Domain/metadata agent: optional role description, backward-compatible bounded
  retry configuration, pure runtime/tool descriptor registries, public agent API
  schemas and port presets. No SDK or executable adapter.
- Backend agent: agent CRUD, filtered cursor pages, owner revision CAS, immutable
  history, duplicate/archive/import/export, schema/example validation, safe catalog
  projections, and actual SQLite integration tests.
- Frontend agent: feature-owned library and tabbed builder, stable port editors,
  live node preview, explicit save/conflict/read-only states, import/export and
  history, plus focused component tests.
- Lead: package wiring, lazy route integration, shell context, browser scenarios,
  verification, independent review/remediation, docs and GitHub delivery.

Public resource shape is `{value, revision, archivedAt}`. The owner revision is
required even when `value` is an immutable published version with no draft revision.
All mutations require the expected owner revision; creation/import assign fresh
identities and metadata server-side. Port IDs survive renaming/reordering/import.

## Honest metadata scope

The default runtime catalog is a provider-independent configuration profile with
execution explicitly unavailable. Unknown runtime IDs remain editable as unresolved
configuration. Do not guess OpenAI/Codex capabilities or model IDs. Reasoning controls
appear only when a registered descriptor supplies the schema.

The default tool catalog is empty. Grant/revoke behavior is tested with explicitly
labeled metadata fixtures; no metadata entry claims an executable integration.
Existing unresolved grants can be inspected and removed. Credential/workspace
selectors expose safe IDs/labels, never secret-store locators or filesystem paths.

Reject conventional credential material within runtime configuration. Do not apply
blanket filtering to legitimate port schemas containing `password` or `token`
properties. Imports do not create or rebind credential records. Instructions and
user task data cannot be guaranteed free of intentionally pasted secrets.

## Verification focus

Test blank custom creation, four arbitrary roles through identical controls,
typed/advanced schema validation and examples, duplicate names, stable port IDs,
save/reload, immutable publication/fresh drafts/history, stale-write conflicts,
search filters before pagination, duplicate/import/export configuration retention,
archive visibility, metadata projections, and malformed/secret-bearing input.

Preserve incomplete local form buffers without overwriting dirty edits on refetch.
Published versions are read-only. Add role/retry defaults without rewriting stored
historical JSON; default retry attempts is one, preserving no-retry behavior.
