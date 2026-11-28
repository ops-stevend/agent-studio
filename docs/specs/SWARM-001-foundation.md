# SWARM-001 — Repository and Development Foundation

Read AGENTS.md and all existing project documentation before proceeding.

## Objective

Establish a clean, maintainable TypeScript monorepo for Swarm Studio with a
working frontend, backend, shared packages and automated development tooling.

## Required repository structure

- apps/web — React frontend.
- apps/server — Fastify API and local application host.
- packages/domain — shared domain definitions.
- packages/engine — orchestration engine.
- packages/runtimes — AI runtime adapters.
- packages/tools — tool and integration abstractions.
- packages/database — database schema and repositories.
- packages/shared — shared utilities.
- tests/e2e — end-to-end tests.
- docs — product and technical documentation.

Adjust package boundaries only where a documented architectural reason exists.

## Implementation requirements

1. Configure pnpm workspaces and shared TypeScript settings.
2. Enable strict TypeScript checking.
3. Configure ESLint, formatting and consistent import conventions.
4. Initialize the React/Vite application.
5. Initialize the Fastify server.
6. Implement GET /api/health.
7. Connect the frontend to the backend health endpoint.
8. Configure environment-variable loading and validation.
9. Provide a safe .env.example.
10. Establish local development and production build commands.
11. Configure Vitest and Playwright.
12. Configure CI to run linting, type checking, tests and builds.
13. Bind the local server to loopback by default.
14. Configure local development CORS narrowly; do not allow arbitrary origins.
15. Establish structured server logging with secret redaction.
16. Create the project documentation specified in SWARM-000.

Provide root commands for dev, build, start, lint, typecheck, test and test:e2e.

## Acceptance criteria

- A clean checkout can install dependencies and start the application using
  documented commands.
- The frontend displays actual backend health status.
- The production build succeeds.
- Type checking and linting pass.
- At least one backend unit test and one browser end-to-end test pass.
- No credentials are required to start the application.
- No production feature is falsely represented as implemented.

Complete the implementation, run verification and provide the standard completion report.
