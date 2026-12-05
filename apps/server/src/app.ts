import { access } from 'node:fs/promises';
import { extname, join } from 'node:path';

import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { Logger } from 'pino';
import type { DatabaseContext } from '@swarm-studio/database';

import { parseEnvironment, type ServerConfig } from './config.js';
import { createLogger } from './logger.js';
import { registerShellApi } from './shell-api.js';
import { registerAgentApi } from './agent-api.js';
import { registerSwarmApi } from './swarm-api.js';
import type { AgentCatalog } from '@swarm-studio/shared/agent-api';
import { ExecutionEngine } from '@swarm-studio/engine';
import { createDefaultRuntimeRegistry } from '@swarm-studio/runtimes/adapters';
import { RuntimeRegistry } from '@swarm-studio/runtimes/registry';
import type { RuntimeAdapter } from '@swarm-studio/domain';
import { registerRunApi } from './run-api.js';

interface AppOptions {
  database?: DatabaseContext;
  config?: ServerConfig;
  logger?: Logger;
  staticRoot?: string;
  agentCatalog?: Partial<AgentCatalog>;
  executionWorker?: boolean;
  runtimeAdapters?: readonly RuntimeAdapter[];
}

export async function buildApp(options: AppOptions = {}) {
  const config = options.config ?? parseEnvironment({});
  const app = Fastify({
    loggerInstance: options.logger ?? createLogger(config.LOG_LEVEL),
    bodyLimit: 1024 * 1024,
    trustProxy: false,
    requestIdHeader: false,
  });

  // Fastify's default 404 message includes the full request URL, including query secrets.
  app.setNotFoundHandler(async (request, reply) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (
      options.staticRoot &&
      request.method === 'GET' &&
      request.headers.accept
        ?.split(',')
        .some((type) => type.trim().split(';')[0] === 'text/html') &&
      pathname !== '/api' &&
      !pathname.startsWith('/api/') &&
      pathname !== '/assets' &&
      !pathname.startsWith('/assets/') &&
      !extname(pathname)
    )
      return reply.code(200).sendFile('index.html');
    return reply.code(404).send({ error: 'Not found' });
  });

  app.addHook('onRequest', async (request, reply) => {
    const host = request.headers.host;
    let hostname: string;
    try {
      if (!host) throw new Error('Missing host');
      const url = new URL(`http://${host}`);
      const canonicalHost = url.host === host || host === `${url.hostname}:80`;
      if (!canonicalHost || url.username || url.password) throw new Error('Invalid host');
      hostname = url.hostname;
    } catch {
      return reply.code(403).send({ error: 'Host is not allowed' });
    }
    if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
      return reply.code(403).send({ error: 'Host is not allowed' });
    }
    const origin = request.headers.origin;
    const sameOrigin = new URL(`http://${host}`).origin;
    const developmentOrigin = config.NODE_ENV !== 'production' && origin === config.WEB_ORIGIN;
    if (origin !== undefined && origin !== sameOrigin && !developmentOrigin) {
      return reply.code(403).send({ error: 'Origin is not allowed' });
    }
    if (request.headers['sec-fetch-site'] === 'cross-site' && !developmentOrigin) {
      return reply.code(403).send({ error: 'Cross-site request is not allowed' });
    }
  });

  await app.register(cors, {
    origin: config.NODE_ENV === 'production' ? false : config.WEB_ORIGIN,
    methods: ['GET', 'HEAD', 'POST', 'PUT'],
    credentials: false,
  });

  app.get('/api/health', async (_request, reply) => {
    if (options.database) options.database.sqlite.prepare('SELECT 1').get();
    reply.header('Cache-Control', 'no-store');
    return { status: 'ok', service: 'swarm-studio', timestamp: new Date().toISOString() };
  });

  const registry = options.runtimeAdapters
    ? new RuntimeRegistry(options.runtimeAdapters)
    : createDefaultRuntimeRegistry();
  const actual = registry.catalog();
  const profiles = new Map(
    actual.filter((runtime) => !registry.get(runtime.id)).map((runtime) => [runtime.id, runtime]),
  );
  for (const configured of options.agentCatalog?.runtimes ?? []) {
    if (registry.get(configured.id)) continue;
    const { adapterVersion: _version, capabilities: _capabilities, ...profile } = configured;
    void _version;
    void _capabilities;
    profiles.set(profile.id, {
      ...profile,
      executionAvailable: false,
      unavailableReason:
        profile.unavailableReason?.trim() ||
        'No executable adapter is registered for this configuration profile.',
    });
  }
  const catalog = {
    ...options.agentCatalog,
    runtimes: [...profiles.values(), ...actual.filter((runtime) => registry.get(runtime.id))],
  };
  const engine = options.database
    ? new ExecutionEngine(options.database, {
        adapters: registry.list(),
        globalConcurrency: config.SWARM_EXECUTION_CONCURRENCY,
        leaseMs: config.SWARM_EXECUTION_LEASE_MS,
      })
    : undefined;
  let pendingWork: Promise<unknown> | undefined;
  let worker: ReturnType<typeof setInterval> | undefined;
  if (engine && (options.executionWorker ?? config.NODE_ENV !== 'test')) {
    engine.recover();
    worker = setInterval(() => {
      // A previous process may have left a lease that was still valid at startup.
      // Recheck expiry continuously, including while other local work is active.
      try {
        engine.recover();
      } catch {
        app.log.error('Execution recovery failed; persisted state retained for inspection');
        return;
      }
      if (pendingWork) return;
      pendingWork = engine
        .tick()
        .catch(() => {
          app.log.error('Execution worker failed; persisted state retained for recovery');
        })
        .finally(() => {
          pendingWork = undefined;
        });
    }, 100);
    worker.unref();
  }
  if (options.database)
    app.addHook('onClose', async () => {
      if (worker) clearInterval(worker);
      engine?.stop();
      await pendingWork;
      options.database!.close();
    });
  await registerShellApi(app, options.database);
  await registerAgentApi(app, options.database, catalog);
  await registerSwarmApi(app, options.database, catalog);
  await registerRunApi(app, options.database, engine, catalog, registry);

  if (options.staticRoot) {
    await access(join(options.staticRoot, 'index.html'));
    await app.register(fastifyStatic, { root: options.staticRoot, index: ['index.html'] });
  }

  return app;
}
