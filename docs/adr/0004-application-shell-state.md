# ADR0004: Application shell, API projections, and state ownership

Status: accepted for SWARM-004.

## Decision

Use React Router for all nine workspace routes, TanStack Query for validated server
state, and Zustand for UI layout and transient editor selection. Persist only UI
layout preferences in browser storage; SQLite remains authoritative for project
data and application settings. Theme preferences use revisioned backend writes.

Expose dashboard projections rather than full definitions or database paths.
Counts come from persisted rows, excluding archived/empty definition owners.
Recent run names resolve pinned published swarm versions. Missing database access
returns an explicit error instead of fabricated zero values.

Put public API schemas in `packages/shared`. Reuse its application-settings schema
in the database and API. Domain common/lifecycle subpath exports avoid importing
provider or persistence modules into the browser. The client validates response
shapes, normalizes errors, supplies cancellation/timeouts, and avoids mutation retries.

Use Tailwind with source-owned shadcn-style Radix primitives and CSS theme tokens.
Keep accessible names independent of responsive text visibility. Modal confirmation
focus starts on cancellation and returns to the trigger; primary/error text uses
theme-specific colors with measured contrast. Render JSON as escaped text.

Future modules have explicit unavailable states. No create, execute, or integration
control implies functionality before its implementation milestone. Native command
navigation, panel resizing, layout reset, console toggling, and settings all work.

## Consequences and limits

Production HTML deep links use a controlled SPA fallback; unknown APIs and missing
assets retain 404s. Browser tests use temporary databases, not project data.
Narrow layouts stack editor panels and hide resizing where it is inappropriate.

The current main JS chunk is approximately 502 kB (154 kB gzip), producing Vite's
default size warning. Preserve that warning; split routes as substantive editors
arrive rather than raising the threshold. Light theme is supported, while the
primary visual design remains charcoal/violet. Actual agent execution is future work.
