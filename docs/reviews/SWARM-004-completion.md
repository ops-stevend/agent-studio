# SWARM-004 completion report

Status: implemented and independently accepted. GitHub CI/merge evidence is in the
milestone pull request and implementation tracker.

## Implementation

Added all nine workspace routes, collapsible navigation, breadcrumbs and command
search, contextual panels, pointer/keyboard inspector resizing, console controls,
notifications, confirmation dialogs, and a global error boundary. Reusable controls
include statuses, fields, tooltips, tables, dialogs, and a safe JSON viewer.

The dashboard reads actual database counts and recent immutable run names. Settings
save through revisioned APIs and persist theme preferences across reloads. Added
shared API schemas, a validated timeout/cancellation-aware client, TanStack Query
conventions, and UI-only Zustand layout storage. Dark/light themes are implemented.
Incomplete modules explicitly state that they are unavailable.

Major changes: `apps/web/src/{components,pages,lib,stores}`, app entry/styles,
`apps/server/src/shell-api.ts`, shared API contracts, frontend/backend tests,
browser scenarios, dependency manifests/lockfile, and ADR0004. No schema migration
was needed to move the existing settings contract into the shared API package.

## Verification

| Command or probe               | Result                                                           |
| ------------------------------ | ---------------------------------------------------------------- |
| `pnpm test`                    | 112 passed across 16 files                                       |
| `pnpm typecheck`               | All apps/packages/tests/tooling passed                           |
| `pnpm lint`                    | ESLint and formatting passed                                     |
| `pnpm build`                   | Production workspace build passed; chunk warning retained        |
| `pnpm test:e2e`                | Eight Chromium cases passed in19.1s                              |
| Independent focused tests      | 22 cases passed across six files                                 |
| Built production browser probe | Default dark dashboard, direct `/studio`, keyboard resize passed |
| Visual inspection              | Dark dashboard/editor and light1440/390 screenshots reviewed     |

Browser coverage includes navigation, real health/retry, API counts, theme persistence,
command search/collapse/console, inspector sizing and modal focus, four viewport
widths without horizontal overflow, and measured primary-label contrast in both themes.
Unit tests use controlled frontend responses; backend/browser/prod probes use real
local APIs and SQLite. No AI integration success is implied.

Independent review corrected responsive icon accessible names and theme text
contrast. Corrected ratios are7.69:1 for dark primary labels,6.65:1 for light
primary labels, and at least6.72:1 for light error text. A confirmation regression
test was fixed to target the newly mounted dialog after reopening rather than a
detached portal element; the application assertion was preserved.

Durable visual evidence: [dark dashboard](assets/swarm-004-dark.png) and
[editor panels](assets/swarm-004-editor.png). Viewport captures are also generated
by the browser suite and uploaded as CI diagnostics.

## Acceptance

All seven criteria met: route navigation, coherent visual design, desktop layout,
appropriate resizing, keyboard/focus usability, actual backend dashboard data,
and passing frontend/build verification. See the independent review for evidence.

## Limitations and next specification

The main JavaScript chunk produces the existing default Vite size warning; route
splitting is planned as the editors grow. Mobile panels stack instead of resizing.
Agent creation, canvas editing, tools, knowledge, and actual execution remain their
later milestones and are clearly labeled in the UI.

Next: SWARM-005 custom Agent Builder and Agent Library.
