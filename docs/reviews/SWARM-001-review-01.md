# SWARM-001 independent implementation review

Specification: `docs/specs/SWARM-001-foundation.md`.
Review date: 2026-11-28.
Verdict: **ACCEPTED**. No unresolved findings remain.

## Scope and method

Reviewed the saved review prompt, AGENTS.md, SWARM-000 and SWARM-001,
architecture/security/data/execution/testing/workflow documents, actual application
source, package boundaries, manifests, lockfile presence, TypeScript settings,
lint/format settings, Vitest and Playwright tests, and CI configuration. This
review does not treat an implementation completion statement as test evidence.
Final README, architecture, testing, security, ADR 0001, and implementation handoff
were inspected after integration. Implementation status may now record acceptance.

## Independent verification

Commands used Node 24.22.3 and pnpm 12.23.0 via the provisioned temporary toolchain.

| Verification                                          | Result                                                                                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                                           | Passed: 24 tests (21 backend and 3 proxy configuration regressions)                                                     |
| `pnpm lint`                                           | Passed: ESLint and Prettier                                                                                             |
| `pnpm typecheck`                                      | Passed: all eight workspaces and root test/tooling configuration                                                        |
| `pnpm build`                                          | Passed: backend, frontend, and six package boundaries                                                                   |
| Built server injection against actual `apps/web/dist` | Passed: index 200, emitted JavaScript asset 200, health 200, unknown API 404                                            |
| Browser E2E                                           | Passed independently: 2 Chromium tests; final revised test repeated 3 times by integration runner: 6 passed, no retries |
| Clean checkout install/start                          | Passed: isolated frozen install, full build, actual production HTTP startup                                             |

The built-server probe imported emitted server code and served actual emitted
frontend files; it did not bind a socket. Backend unit tests use Fastify injection.
The separate Chromium run confirmed actual backend health and intercepted-failure
recovery. Socket/browser checks required elevated execution because the sandbox
blocks local sockets. A simultaneous integration runner encountered a trace
artifact cleanup collision; runners then ran sequentially. A separate sequential
run exposed a real E2E observation race: React StrictMode canceled the first effect
request after response selection but before `response.json()` completed. The
success test now captures only completed response bodies and asserts that the
rendered timestamp matches an exact valid health payload received from the actual
backend. Independent source review confirms this preserves the acceptance
assertion. The integration runner repeated both final browser tests three times:
**6 passed in 6.3 seconds, without retries**. No application behavior changed.

The isolated source copy excluded .git, node_modules, dist, .env, local secret/config
directories, and browser artifacts. Frozen offline installation copied cached
packages using `--store-dir /home/steven/.local/share/pnpm/store/v11
--package-import-method copy`; pnpm otherwise selected an uncached temporary store.
The final lockfile installed successfully and the copy built successfully.
`PORT=3131 pnpm start` then served the actual built index and `/api/health` over
loopback HTTP without credentials or .env. The smoke harness stopped its server.

## Findings and remediation handoff

### SWARM-001-R01 — configurable backend does not update development proxy

- Original severity: **Minor**; status: **RESOLVED**.
- Affected requirements: 7 (frontend/backend connection), 8 (environment loading
  and validation), 10 (local development commands).
- Location: `apps/web/vite.config.ts:11`; `apps/server/src/config.ts:10`.
- Defect: the backend accepts a configurable port and IPv6 loopback host, while
  Vite always proxies API calls to `http://127.0.0.1:3001`.
- Evidence: `PORT` accepts any integer from 1 to 65535 and `HOST` includes `::1`;
  the Vite proxy target is a literal string independent of either value.
- Impact: defaults work, but changing an accepted backend address makes the
  documented development application unable to obtain health from that backend.
- Expected behavior: the development proxy uses the validated backend address,
  or development configuration explicitly rejects unsupported address changes.
- Recommended correction: derive the proxy target from the same validated root
  environment, including bracketed IPv6 handling. Keep secrets out of browser
  environment definitions and generated assets.
- Verification criteria: start development with a nondefault valid `PORT` and
  confirm `/api/health` through Vite reaches that server; also check supported
  IPv6 configuration, or reject it explicitly for development.

Resolution: Vite now reads validated loopback HOST/PORT from process/root environment
without exposing server environment to client assets. Direct configuration execution
with HOST=::1 and PORT=3132 produced `http://[::1]:3132`. Three passing regression
tests cover custom ports, bracketed IPv6, and rejection of nonloopback hosts.
The separate TypeScript7 web dependency was removed to align all workspaces with
ADR 0001 and the root TypeScript6 toolchain; final typecheck/build passed.

No critical or major source defects were identified, and no minor findings remain.

## Requirement and acceptance assessment

The required repository boundaries exist. Strict TypeScript, pnpm workspaces,
React/Vite, Fastify, real backend health, root commands, validation, credential-free
defaults, loopback binding, exact-origin development CORS, structured logging and
redaction, Vitest, Playwright, and CI checks are implemented. The frontend validates
the response and shows failure/retry states. Tests exercise host/origin rejection,
production origin policy, configuration rejection without value disclosure,
redaction, API 404 behavior, and static hosting. The six shared package entrypoints
are explicitly future functionality, and the UI states the limited milestone scope.

Production frontend hosting resolves correctly from the emitted server location.
The environment-file path resolves to the same repository root from both source
and emitted modules. Host/origin checks precede routes; request logging omits URLs,
headers, and bodies. No provider credentials or mocked provider integration is
required or presented as implemented.

| Acceptance criterion                                         | Review assessment                                  |
| ------------------------------------------------------------ | -------------------------------------------------- |
| Clean checkout installs and starts using documented commands | Passed independently: isolated install/build/start |
| Frontend displays actual backend health                      | Passed independently in actual Chromium            |
| Production build succeeds                                    | Passed independently                               |
| Type checking and lint pass                                  | Passed independently                               |
| Backend unit and browser E2E tests pass                      | Passed: 24 unit/config tests and 2 browser tests   |
| No credentials required                                      | Passed by inspected defaults and backend tests     |
| No false production feature claims                           | Passed for application and final documentation     |

## Final handoff

All SWARM-001 acceptance criteria are met. No remediation remains. Production
scripts currently target POSIX; browser CI targets Ubuntu. Provider execution,
database persistence, domain functionality, and orchestration remain explicitly
unimplemented and belong to subsequent specifications. Remote GitHub CI has been
configured; a remote run result was not available to this review.

The lead should record acceptance, complete the authorized GitHub branch/merge
workflow subject to repository checks, and proceed to SWARM-002 under the user's
standing authorization for sequential milestones.
