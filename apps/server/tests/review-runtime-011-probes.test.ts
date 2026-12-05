import { afterEach, expect, it, vi } from 'vitest';
import { DefinitionRepository, openDatabase } from '@swarm-studio/database';
import { DeterministicDemoRuntime } from '@swarm-studio/runtimes/adapters';
import { buildApp } from '../src/app.js';
import { parseEnvironment } from '../src/config.js';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function setup(adapter: DeterministicDemoRuntime) {
  const database = openDatabase(':memory:');
  const definitions = new DefinitionRepository(database);
  const metadata = { createdAt: '2026-12-04T00:00:00.000Z', updatedAt: '2026-12-04T00:00:00.000Z' };
  definitions.createAgent({
    id: 'worker',
    name: 'Independent simulated probe',
    state: 'draft',
    systemInstructions: 'Probe',
    runtime: { runtimeId: 'demo', timeoutMs: 20, config: {} },
    lifecycle: { completion: 'turn_complete' },
    metadata,
  });
  definitions.publishAgent('worker', 0, 'worker-v1');
  definitions.createSwarm({
    id: 'team',
    name: 'Probe',
    state: 'draft',
    agentNodes: [
      {
        kind: 'agent',
        id: 'worker',
        definition: { definitionId: 'worker', versionId: 'worker-v1' },
      },
    ],
    metadata,
  });
  definitions.publishSwarm('team', 0, 'team-v1');
  const app = await buildApp({
    database,
    runtimeAdapters: [adapter],
    executionWorker: false,
    config: parseEnvironment({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
  });
  apps.push(app);
  return {
    database,
    start: () =>
      app.inject({
        method: 'POST',
        url: '/api/runs',
        payload: { swarmId: 'team', versionId: 'team-v1' },
      }),
  };
}

it('independent probe: hung prerequisite checks time out without execution persistence or provider creation', async () => {
  const adapter = new DeterministicDemoRuntime();
  const available = vi
    .spyOn(adapter, 'checkAvailability')
    .mockImplementation(() => new Promise(() => {}));
  const create = vi.spyOn(adapter, 'createSession');
  const { database, start } = await setup(adapter);
  const response = await start();
  expect(response.statusCode, response.body).toBe(400);
  expect(response.json().error.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'runtime.preflight_timeout' }),
  );
  expect(available).toHaveBeenCalledOnce();
  expect(create).not.toHaveBeenCalled();
  for (const table of ['runs', 'sessions', 'turns', 'jobs', 'events', 'provider_sessions'])
    expect(database.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()).toEqual({
      count: 0,
    });
});

it('independent probe: thrown provider prerequisite errors do not expose their credential text', async () => {
  const adapter = new DeterministicDemoRuntime();
  vi.spyOn(adapter, 'checkAuthentication').mockRejectedValue(
    new Error('secret_probe_011_bearer_token'),
  );
  const create = vi.spyOn(adapter, 'createSession');
  const { database, start } = await setup(adapter);
  const response = await start();
  expect(response.statusCode, response.body).toBe(400);
  expect(response.json().error.code).toBe('EXECUTION_REJECTED');
  expect(response.body).not.toContain('secret_probe_011_bearer_token');
  expect(create).not.toHaveBeenCalled();
  expect(database.sqlite.prepare('SELECT COUNT(*) AS count FROM runs').get()).toEqual({ count: 0 });
});

it('independent probe: runtime metadata overrides cannot forge adapter discovery or executable profiles', async () => {
  const adapter = new DeterministicDemoRuntime();
  const { RuntimeRegistry } = await import('@swarm-studio/runtimes/registry');
  const registry = new RuntimeRegistry([adapter]);
  const actual = registry.catalog().find((entry) => entry.id === 'demo')!;
  const forged = {
    ...actual,
    adapterVersion: 'forged-version',
    executionAvailable: false,
    unavailableReason: 'Forged unavailable adapter',
    configSchema: { type: 'object' as const, additionalProperties: false },
    supports: { model: true, workspace: true, persistentSessions: true },
    capabilities: { ...actual.capabilities!, usage: true, persistentSessions: true },
  };
  const app = await buildApp({
    database: openDatabase(':memory:'),
    runtimeAdapters: [adapter],
    executionWorker: false,
    config: parseEnvironment({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
    agentCatalog: {
      runtimes: [forged, { ...forged, id: 'metadata-only', executionAvailable: true }],
    },
  });
  apps.push(app);
  const catalog = (await app.inject('/api/agent-catalog')).json();
  expect(catalog.runtimes.find((entry: { id: string }) => entry.id === 'demo')).toEqual(actual);
  expect(catalog.runtimes.find((entry: { id: string }) => entry.id === 'custom')).toMatchObject({
    executionAvailable: false,
  });
  const profile = catalog.runtimes.find((entry: { id: string }) => entry.id === 'metadata-only');
  expect(profile.executionAvailable).toBe(false);
  expect(profile.unavailableReason).toBeTruthy();
  expect(profile).not.toHaveProperty('adapterVersion');
  expect(profile).not.toHaveProperty('capabilities');
});
