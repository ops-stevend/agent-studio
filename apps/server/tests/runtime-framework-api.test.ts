import { afterEach, describe, expect, it, vi } from 'vitest';
import { DefinitionRepository, openDatabase, type DatabaseContext } from '@swarm-studio/database';
import type { JsonObject, RuntimeAdapter } from '@swarm-studio/domain';
import { DeterministicDemoRuntime } from '@swarm-studio/runtimes/adapters';
import { DemoRuntimeMetadata } from '@swarm-studio/runtimes/metadata';
import { AgentCatalogResponseSchema, type AgentCatalog } from '@swarm-studio/shared/agent-api';
import { RunDetailResponseSchema } from '@swarm-studio/shared/run-api';
import { buildApp } from '../src/app.js';
import { parseEnvironment } from '../src/config.js';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
const timestamp = '2026-12-04T00:00:00.000Z';
const port = (id: string, direction: 'input' | 'output') => ({
  id,
  name: id,
  direction,
  schema: { type: 'string' },
});
async function fixture(
  options: {
    adapter?: RuntimeAdapter;
    runtimeId?: string;
    config?: JsonObject;
    credentialRef?: string;
    workspaceId?: string;
    persistent?: boolean;
    catalog?: Partial<AgentCatalog>;
    worker?: boolean;
  } = {},
) {
  const database = openDatabase(':memory:');
  const definitions = new DefinitionRepository(database);
  definitions.createAgent({
    id: 'worker',
    name: 'Runtime contract fixture',
    state: 'draft',
    systemInstructions: 'Explicit simulated runtime fixture.',
    runtime: {
      runtimeId: options.runtimeId ?? 'demo',
      config: options.config ?? { outputs: { answer: 'framework result' } },
      ...(options.credentialRef ? { credentialRef: options.credentialRef } : {}),
      ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
    },
    ...(options.persistent ? { memory: { mode: 'session' } } : {}),
    inputPorts: [port('question', 'input')],
    outputPorts: [port('answer', 'output')],
    lifecycle: { completion: 'turn_complete' },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  definitions.publishAgent('worker', 0, 'worker-v1');
  definitions.createSwarm({
    id: 'team',
    name: 'Runtime contract swarm',
    state: 'draft',
    agentNodes: [
      {
        kind: 'agent',
        id: 'worker-node',
        definition: { definitionId: 'worker', versionId: 'worker-v1' },
      },
    ],
    inputs: [
      { port: port('input', 'input'), targets: [{ nodeId: 'worker-node', portId: 'question' }] },
    ],
    outputs: [
      { port: port('result', 'output'), source: { nodeId: 'worker-node', portId: 'answer' } },
    ],
    executionPolicy: { completion: 'outputs_ready' },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  definitions.publishSwarm('team', 0, 'team-v1');
  const app = await buildApp({
    database,
    config: parseEnvironment({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
    runtimeAdapters: [options.adapter ?? new DeterministicDemoRuntime()],
    executionWorker: options.worker ?? false,
    ...(options.catalog ? { agentCatalog: options.catalog } : {}),
  });
  apps.push(app);
  return {
    app,
    database,
    start: () =>
      app.inject({
        method: 'POST',
        url: '/api/runs',
        payload: {
          swarmId: 'team',
          versionId: 'team-v1',
          inputs: { input: 'hello' },
        },
      }),
  };
}
function executionCounts(database: DatabaseContext) {
  return Object.fromEntries(
    [
      'runs',
      'run_agent_versions',
      'sessions',
      'turns',
      'jobs',
      'events',
      'messages',
      'approvals',
      'execution_states',
      'execution_deliveries',
      'provider_sessions',
    ].map((table) => [
      table,
      database.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get(),
    ]),
  );
}

describe('SWARM-011 registered runtime HTTP contract (simulated adapters, actual SQLite)', () => {
  it('discovers exact registered versions, configuration schemas and executable capabilities', async () => {
    const { app } = await fixture();
    const response = await app.inject('/api/agent-catalog');
    expect(response.statusCode).toBe(200);
    const catalog = AgentCatalogResponseSchema.parse(response.json());
    expect(catalog.runtimes.map((runtime) => runtime.id)).toEqual(['custom', 'demo']);
    expect(catalog.runtimes.find((runtime) => runtime.id === 'demo')).toMatchObject({
      adapterVersion: DemoRuntimeMetadata.version,
      configSchema: DemoRuntimeMetadata.configurationSchema,
      capabilities: DemoRuntimeMetadata.capabilities,
      executionAvailable: true,
    });
    expect(catalog.runtimes.find((runtime) => runtime.id === 'custom')).toMatchObject({
      executionAvailable: false,
      unavailableReason: expect.stringMatching(/no executable adapter/i),
    });
    const empty = await buildApp({
      database: openDatabase(':memory:'),
      runtimeAdapters: [],
      executionWorker: false,
      config: parseEnvironment({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
    });
    apps.push(empty);
    expect(
      (await empty.inject('/api/agent-catalog'))
        .json()
        .runtimes.map((entry: { id: string }) => entry.id),
    ).toEqual(['custom']);
  });

  it('catalog discovery follows injected adapters rather than the default demo descriptor', async () => {
    const adapter: RuntimeAdapter = {
      id: 'catalog-fixture',
      version: '2.3.4',
      kind: 'test_demo',
      replaySafety: 'safe',
      metadata: {
        ...DemoRuntimeMetadata,
        id: 'catalog-fixture',
        version: '2.3.4',
        label: 'Injected contract fixture',
      },
      validateConfiguration: () => ({ valid: true, diagnostics: [] }),
      checkAvailability: async () => ({ available: true, diagnostics: [] }),
      checkAuthentication: async () => ({ status: 'not_required', diagnostics: [] }),
      createSession: async (context) => ({
        runId: context.runId,
        sessionId: context.sessionId,
        runtimeId: 'catalog-fixture',
        adapterVersion: '2.3.4',
        externalId: 'catalog-fixture-session',
        status: 'active',
      }),
      disposeSession: async () => {},
      execute: async (input) => ({
        outputs: {},
        completion: 'completed',
        providerSessionId: input.managedSession.externalId,
      }),
      executeStream: async function* (input) {
        yield { type: 'result', result: await adapter.execute(input) };
      },
      cancel: async () => {},
    };
    const { app } = await fixture({ adapter, runtimeId: adapter.id });
    const catalog = AgentCatalogResponseSchema.parse(
      (await app.inject('/api/agent-catalog')).json(),
    );
    expect(catalog.runtimes.map((runtime) => runtime.id)).toEqual(['custom', 'catalog-fixture']);
    expect(catalog.runtimes[1]).toMatchObject({
      adapterVersion: '2.3.4',
      name: 'Injected contract fixture',
      executionAvailable: true,
      capabilities: adapter.metadata.capabilities,
      configSchema: adapter.metadata.configurationSchema,
    });
  });

  it('never treats available catalog metadata as executor registration', async () => {
    const { database, start } = await fixture({
      runtimeId: 'metadata-only',
      catalog: {
        runtimes: [
          {
            id: 'metadata-only',
            name: 'Metadata only',
            description: 'No executable adapter.',
            executionAvailable: true,
            configSchema: { type: 'object' },
            supports: { model: false, workspace: false, persistentSessions: false },
          },
        ],
      },
    });
    const before = executionCounts(database);
    const response = await start();
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json().error.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'runtime.unavailable' }),
    );
    expect(executionCounts(database)).toEqual(before);
  });

  it.each([
    { credentialRef: 'unresolved-reference' },
    { config: { delayMs: 1001 } },
    { workspaceId: 'unavailable-workspace' },
    { persistent: true },
  ])(
    'rejects unsupported or invalid configuration before any execution writes: %j',
    async (options) => {
      const adapter = new DeterministicDemoRuntime();
      const create = vi.spyOn(adapter, 'createSession');
      const execute = vi.spyOn(adapter, 'execute');
      const stream = vi.spyOn(adapter, 'executeStream');
      const { database, start } = await fixture({ ...options, adapter });
      const before = executionCounts(database);
      const response = await start();
      expect(response.statusCode, response.body).toBe(400);
      expect(response.json().error).toMatchObject({
        code: 'INVALID_EXECUTION',
        diagnostics: expect.arrayContaining([
          expect.objectContaining({
            severity: 'error',
            message: expect.stringMatching(/runtime|session|configuration|workspace|credential/i),
          }),
        ]),
      });
      expect(executionCounts(database)).toEqual(before);
      expect(create).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
      expect(stream).not.toHaveBeenCalled();
    },
  );

  it('applies adapter-specific configuration validation after catalog schema validation', async () => {
    const adapter = new DeterministicDemoRuntime();
    const validate = vi
      .spyOn(adapter, 'validateConfiguration')
      .mockReturnValue({ valid: false, diagnostics: [] });
    const availability = vi.spyOn(adapter, 'checkAvailability');
    const create = vi.spyOn(adapter, 'createSession');
    const execute = vi.spyOn(adapter, 'execute');
    const { database, start } = await fixture({ adapter });
    const before = executionCounts(database);
    const response = await start();
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json().error.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'runtime.configuration' }),
    );
    expect(validate).toHaveBeenCalledOnce();
    expect(availability).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(executionCounts(database)).toEqual(before);
  });

  it.each(['availability', 'authentication'] as const)(
    'checks asynchronous %s before writing or creating a provider session',
    async (failure) => {
      const adapter = new DeterministicDemoRuntime();
      const availability = vi.spyOn(adapter, 'checkAvailability');
      const authentication = vi.spyOn(adapter as RuntimeAdapter, 'checkAuthentication');
      if (failure === 'availability')
        availability.mockImplementation(async () => {
          await Promise.resolve();
          return { available: false, diagnostics: [] };
        });
      else
        authentication.mockImplementation(async () => {
          await Promise.resolve();
          return { status: 'unavailable', diagnostics: [] };
        });
      const create = vi.spyOn(adapter, 'createSession');
      const execute = vi.spyOn(adapter, 'execute');
      const stream = vi.spyOn(adapter, 'executeStream');
      const { database, start } = await fixture({ adapter });
      const before = executionCounts(database);
      const response = await start();
      expect(response.statusCode, response.body).toBe(400);
      expect(response.json().error.diagnostics).toContainEqual(
        expect.objectContaining({
          code: failure === 'availability' ? 'runtime.unavailable' : 'runtime.authentication',
          message: expect.stringMatching(/check|configure/i),
        }),
      );
      expect(availability).toHaveBeenCalledOnce();
      if (failure === 'authentication') expect(authentication).toHaveBeenCalledOnce();
      else expect(authentication).not.toHaveBeenCalled();
      expect(executionCounts(database)).toEqual(before);
      expect(create).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
      expect(stream).not.toHaveBeenCalled();
    },
  );

  it('runs the actual registered demo stream and retains result metadata with its provider binding', async () => {
    const { app, start } = await fixture({ worker: true });
    const created = await start();
    expect(created.statusCode, created.body).toBe(201);
    const runId = String(created.json().id);
    await vi.waitFor(
      async () => {
        const detail = RunDetailResponseSchema.parse(
          (await app.inject(`/api/runs/${runId}`)).json(),
        );
        expect(detail.run.state).toBe('completed');
      },
      { timeout: 5000, interval: 30 },
    );
    const detail = RunDetailResponseSchema.parse((await app.inject(`/api/runs/${runId}`)).json());
    expect(detail.run.outputs).toEqual({ result: 'framework result' });
    expect(detail.sessions[0]).toMatchObject({
      runtimeId: 'demo',
      adapterVersion: DemoRuntimeMetadata.version,
      providerSession: {
        externalId: expect.stringMatching(/^demo-/),
        adapterVersion: DemoRuntimeMetadata.version,
        status: 'closed',
      },
    });
    expect(detail.events).toContainEqual(
      expect.objectContaining({
        type: 'runtime.stream',
        payload: expect.objectContaining({ type: 'diagnostic' }),
      }),
    );
    expect(detail.events).toContainEqual(
      expect.objectContaining({
        type: 'runtime.result',
        payload: expect.objectContaining({
          providerSessionId: detail.sessions[0]?.providerSession?.externalId,
        }),
      }),
    );
    const reread = RunDetailResponseSchema.parse((await app.inject(`/api/runs/${runId}`)).json());
    expect(reread.sessions).toEqual(detail.sessions);
    expect(reread.events).toEqual(detail.events);
  });
});
