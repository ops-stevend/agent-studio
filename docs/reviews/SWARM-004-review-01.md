# SWARM-004 independent review 01

Date: 2026-11-28. Reviewer: independent application-shell review agent.

Review status: **ACCEPTED** for SWARM-004. Both accessibility findings are
resolved. Independent source review, screenshot inspection and targeted tests,
plus the lead's attributed final workspace and Chromium results below, satisfy
the application-shell acceptance criteria. No unresolved review findings remain.

## Scope

Reviewed the saved SWARM-004 specification and master instructions, architecture,
implementation status, security/testing guidance, all application shell routes and
pages, API client/query conventions, editor store, reusable UI components, shell
API and tests, shared API schemas, and production deep-link handling. No engine,
runtime, tool, or future editor implementation is claimed by this milestone.

## Findings and remediation

### R1 — P2: narrow-screen icon controls lose accessible names (resolved)

At widths at or below 760px, responsive CSS hides navigation labels and the
command-search button's text. Before correction, navigation links only had a
`title` when the store's explicit collapsed flag was set; automatic responsive
collapse therefore left the default-state links unnamed. The search button also
had no persistent accessible label. This violated usable navigation/focus
requirements for the responsive shell.

The lead added an unconditional `aria-label={label}` to each navigation link and
`aria-label="Go to anything"` to the search button. Independent source inspection
confirmed both corrections. These names remain available when CSS hides text.

### R2 — P2: primary dialog and light-theme error text contrast (resolved)

Final source inspection found `.ui-button-primary` uses white text on the dark
theme's pale violet `--accent: #b5a0ff`, including the confirmation dialog's
primary action. Relative-luminance calculation gives **2.23:1**, below 4.5:1 for
its small normal-weight text. Light-theme `.ui-field-error` uses `#ff9caf` on
white (**1.98:1**); `.error-banner` likewise uses pale `#d8ad91` over a pale
background. The specification explicitly requires accessible contrast.

The lead added theme-aware `--accent-foreground` and `--error-text` variables and
applied them to primary controls, field errors, dialog errors and error banners.
Independent source inspection and luminance calculation confirm the corrected
dark primary foreground `#21172e` achieves **7.69:1**, light primary white on
`#6844be` achieves **6.65:1**, and light error `#9f2b43` achieves **7.24:1** on
white (**6.72:1** on the light page background). Dark error text retains **8.70:1**
on its surface. No unresolved source-review findings remain.

## Independent verification

Command (Node24.22.3 and pnpm12.23.0 on PATH):

```sh
pnpm exec vitest run apps/web/tests apps/server/tests/shell-api.test.ts
```

Original independent run: **6 files, 22 tests passed**, start 20:31:32,
duration 3.25s. Final independent rerun after R1 and R2 corrections:
**6 files, 22 tests passed**, start 13:28:46, duration 3.38s.

This includes frontend schema/network/error handling, layout persistence and
bounds, backend-derived dashboard rendering, future-module navigation, settings
revision/theme application, form errors and safe JSON rendering, confirmation
failure/retry/focus return, notifications, actual SQLite counts and pinned names,
settings reopen durability and stale-writer rejection, unavailable/error responses,
foreign-origin write rejection, and production deep links.

The frontend tests explicitly stub network responses. Server shell tests use real
temporary SQLite databases and Fastify injection. Neither demonstrates a live AI
provider integration, which is outside this specification.

## Boundary and behavior evidence

- All nine requested destinations have route definitions and navigation entries;
  unknown routes have an explicit recovery state.
- Dashboard counts originate in a database transaction. Archived/deleted-only
  definitions are excluded; active runs exclude terminal states. Recent rows use
  the run's pinned swarm version name, rather than an edited draft name.
- Settings use strict public schemas, server-side validation and repository CAS.
  Errors omit invalid submitted values and raw database details. The API rejects
  foreign browser writes through the existing server security boundary.
- Public shell responses expose counts, run summaries and application preferences;
  credential records, secret values, workspace filesystem paths and full
  definition bodies are absent. Browser persistence contains validated layout
  preferences and excludes project selection and definitions.
- Future modules, editor panels and execution console explicitly state that their
  capabilities are unavailable. Existing controls perform real navigation,
  layout, connection checks or persisted preference operations.
- Inspector resizing supports pointer capture and keyboard changes with bounded
  values. Navigation search uses a modal native dialog with filtering, Tab/Enter
  navigation and Escape dismissal. Confirmation uses a modal Radix dialog with
  cancellation focus, focus restoration and pending/failure behavior.
- The root error boundary encloses the application providers. Reusable statuses,
  fields, tooltips, tables, dialogs, JSON viewer and notifications are implemented.

## Visual inspection and final verification

Independently inspected the lead-generated Chromium screenshot artifacts
`shell-1440.png` and `shell-390.png` under the dashboard viewport test output.
These show the light theme after the persisted-theme test: coherent hierarchy,
aligned panels, legible controls and no visible horizontal content overflow.
The narrow decorative illustration is intentionally clipped within its card.

Also independently inspected `/tmp/swarm-shell-dark.png` and
`/tmp/swarm-shell-editor.png`, captured by the lead against the built production
server with a temporary database. The default charcoal/violet theme is cohesive;
dashboard hierarchy, context panel, inspector and console remain aligned and
legible. The editor prominently identifies unavailable functionality. No visual
blocker was observed at these inspected sizes.

The lead reports the first Chromium run passed all seven browser tests in 22.4s,
covering all routes, real backend health/retry, inspector keyboard resize and
confirmation focus restoration, command navigation/collapse/console, persisted
theme, actual API counts and four viewport widths. The lead also reports a
successful production build and actual built-server probe on port 3055. Browser
execution is lead-owned; these results are attributed evidence, distinct from
this reviewer's independent test run and screenshot inspection.

After both accessibility corrections, the lead reports the final Chromium run
passed **8/8 cases in 19.1s**. Coverage includes computed primary-button contrast
in both themes, accessible narrow-screen controls, all routes, inspector resize,
modal focus restoration, command navigation, persisted settings, actual API counts
and four viewport widths. The lead also reports **112 unit tests passed**, full
strict TypeScript checks including browser DOM tooling passed, and lint passed.
These final browser and complete-workspace results are attributed to the lead;
the 22-case focused rerun above was independently executed by this reviewer.

The production build reports a 501.89 kB JavaScript chunk (154.14 kB gzip) and a
Vite size warning. Route splitting as the editors grow is a documented future
optimization; it does not block the shell's current acceptance criteria.

The production build and built-server probe passed before the final CSS color
token correction. The lead will repeat the production build in CI; that final
CI result is not claimed here. The correction changes theme variables and their
CSS uses only, and final Chromium verification exercised those colors.

The lead exclusively owns browser execution and complete workspace checks to avoid
competing servers or test-output writes. No Git mutations or implementation edits
were performed by this reviewer. The next specification is SWARM-005, Custom Agent
Builder; future editors and execution remain explicitly unavailable in this shell.
