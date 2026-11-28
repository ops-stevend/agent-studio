# ADR 0001: Foundation toolchain and application hosting

Status: accepted for SWARM-001.

## Context

The initial machine had Node 16 and no pnpm. The project requires supported stable
dependencies, strict TypeScript, credential-free startup, and a local-only host.

## Decision

Target Node 24 LTS and pin pnpm 12.23.0. Resolve package versions from the npm
registry and commit the lockfile. Use TypeScript 6.0.3 because the current
typescript-eslint peer range is `>=4.8.4 <6.1.0`; the newest TypeScript 7 is not
yet supported by that parser. Match Node type definitions to Node 24.

Use pnpm's current `allowBuilds` policy to allow the required esbuild install
script explicitly. Keep package boundaries from SWARM-001; the six shared
packages contain no implemented domain or runtime functionality yet.

During development Vite proxies `/api` to Fastify. In production Fastify serves
the built frontend and API at one loopback origin. Validate environment values,
host headers, origins, and Fetch Metadata; do not trust forwarding headers.
Log request IDs and methods while omitting headers, bodies, and URLs. Apply
structured secret-key redaction; arbitrary freeform strings are not guaranteed
to be sanitized, so never log model context, credentials, or untrusted payloads.

## Consequences

One production process is sufficient for V1 foundation. Shared-package APIs
arrive in later milestones. Current shell scripts target POSIX. Browser CI runs
on Ubuntu; this Fedora workstation uses Playwright's fallback browser build,
subject to verification. No installed system Node version is changed.

## References

- [Node release lifecycle](https://github.com/nodejs/Release)
- [Vite requirements](https://vite.dev/guide/)
- [pnpm build policies](https://pnpm.io/settings#allowbuilds)
- [SWARM-001](../specs/SWARM-001-foundation.md)
