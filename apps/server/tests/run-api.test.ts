import { afterEach, describe, expect, it } from 'vitest';
import {
  DefinitionRepository,
  QueueRepository,
  openDatabase,
  type DatabaseContext,
} from '@swarm-studio/database';
import { ExecutionEngine, DeterministicDemoRuntime } from '@swarm-studio/engine';
import type { JsonObject } from '@swarm-studio/domain';
import {
  RunDetailResponseSchema,
  RunEventsResponseSchema,
  RunListResponseSchema,
} from '@swarm-studio/shared/run-api';
import { buildApp } from '../src/app.js';
import { parseEnvironment } from '../src/config.js';

const timestamp = '2026-12-04T00:00:00.000Z';
const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
const port = (id: string, direction: 'input' | 'output') => ({
  id,
  name: id,
  direction,
  schema: { type: 'string' },
});
async function fixture(
  options: {
    runtimeId?: string;
    config?: JsonObject;
    invalidGraph?: boolean;
    executionWorker?: boolean;
    abandonedLease?: boolean;
  } = {},
) {
  const database = openDatabase(':memory:');
  const definitions = new DefinitionRepository(database);
  definitions.createAgent({
    id: 'worker',
    name: 'Simulated worker',
    state: 'draft',
    systemInstructions: 'Test/demo fixture only.',
    runtime: {
      runtimeId: options.runtimeId ?? 'demo',
      config: options.config ?? { outputs: { answer: 'simulated result' } },
    },
    inputPorts: [port('question', 'input')],
    outputPorts: [port('answer', 'output')],
    lifecycle: {
      completion: 'turn_complete',
      retry: { maxAttempts: options.abandonedLease ? 2 : 1 },
    },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  definitions.publishAgent('worker', 0, 'worker-v1');
  definitions.createSwarm({
    id: 'team',
    name: 'Simulated team',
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
      {
        port: port('result', 'output'),
        source: { nodeId: options.invalidGraph ? 'missing-node' : 'worker-node', portId: 'answer' },
      },
    ],
    executionPolicy: { completion: 'outputs_ready' },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  definitions.publishSwarm('team', 0, 'team-v1');
  let abandonedRunId: string | undefined;
  if (options.abandonedLease) {
    const abandoned = new ExecutionEngine(database, {
      executors: [new DeterministicDemoRuntime()],
    });
    abandonedRunId = abandoned.startRun({
      swarm: definitions.getSwarmVersion('team', 'team-v1'),
      agents: [definitions.getAgentVersion('worker', 'worker-v1')],
      inputs: { input: 'before process interruption' },
    }).id;
    const lease = new QueueRepository(database).claimNext({
      owner: 'previous-process',
      now: new Date().toISOString(),
      leaseMs: 1000,
      globalConcurrency: 1,
      kinds: ['swarm.activation'],
    });
    expect(lease?.job.runId).toBe(abandonedRunId);
    // No old worker remains to heartbeat this lease. It is still valid at restart.
    abandoned.stop();
  }
  const app = await buildApp({
    database,
    config: parseEnvironment({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
    executionWorker: options.executionWorker ?? false,
  });
  apps.push(app);
  const start = (inputs: JsonObject = { input: 'hello' }) =>
    app.inject({
      method: 'POST',
      url: '/api/runs',
      payload: { swarmId: 'team', versionId: 'team-v1', inputs },
    });
  return { app, database, definitions, start, abandonedRunId };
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
    ].map((table) => [
      table,
      database.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get(),
    ]),
  );
}

describe('authoritative durable run HTTP API (simulated demo, real SQLite)', () => {
  it('recovers an abandoned lease that expires after worker startup without restarting again', async () => {
    const { app, database, abandonedRunId } = await fixture({
      executionWorker: true,
      abandonedLease: true,
    });
    const jobs = new QueueRepository(database);
    expect(jobs.listJobs(abandonedRunId!)[0]?.state).toBe('running');
    let detail = RunDetailResponseSchema.parse(
      (await app.inject(`/api/runs/${abandonedRunId}`)).json(),
    );
    for (let attempt = 0; attempt < 100 && detail.run.state !== 'completed'; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      detail = RunDetailResponseSchema.parse(
        (await app.inject(`/api/runs/${abandonedRunId}`)).json(),
      );
    }
    expect(detail.run.state).toBe('completed');
    expect(detail.run.outputs).toEqual({ result: 'simulated result' });
    expect(jobs.listJobs(abandonedRunId!)[0]).toMatchObject({ state: 'completed', attempts: 2 });
    expect(detail.events.some((event) => event.type === 'job.recovered')).toBe(true);
  });

  it('rejects unavailable services and missing immutable versions', async () => {
    const unavailable = await buildApp({
      config: parseEnvironment({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }),
    });
    apps.push(unavailable);
    expect((await unavailable.inject('/api/runs')).statusCode).toBe(503);
    const { app, database } = await fixture();
    const before = executionCounts(database);
    const missing = await app.inject({
      method: 'POST',
      url: '/api/runs',
      payload: { swarmId: 'team', versionId: 'missing', inputs: { input: 'hello' } },
    });
    expect(missing.statusCode).toBe(404);
    expect(executionCounts(database)).toEqual(before);
    expect((await app.inject('/api/runs/missing')).statusCode).toBe(404);
  });

  it('revalidates stored graph definitions and creates no execution records for an invalid graph', async () => {
    const { database, start } = await fixture({ invalidGraph: true });
    const before = executionCounts(database);
    const rejected = await start();
    expect(rejected.statusCode, rejected.body).toBe(400);
    expect(rejected.json().error.code).toBe('INVALID_EXECUTION');
    expect(
      rejected
        .json()
        .error.diagnostics.some(
          (diagnostic: { severity: string }) => diagnostic.severity === 'error',
        ),
    ).toBe(true);
    expect(executionCounts(database)).toEqual(before);
  });

  it('rejects metadata-only runtimes and invalid demo configuration without writing runs or jobs', async () => {
    for (const options of [{ runtimeId: 'custom' }, { config: { delayMs: 1001 } }]) {
      const { database, start } = await fixture(options);
      const before = executionCounts(database);
      const rejected = await start();
      expect(rejected.statusCode, rejected.body).toBe(400);
      expect(rejected.json().error.code).toBe('INVALID_EXECUTION');
      expect(executionCounts(database)).toEqual(before);
    }
  });

  it('validates actual initial inputs against public schemas and rejects caller-supplied execution definitions', async () => {
    const { app, database, start } = await fixture();
    const before = executionCounts(database);
    for (const inputs of [{}, { input: 123 }, { input: 'hello', unknown: 'value' }]) {
      const rejected = await start(inputs);
      expect(rejected.statusCode, rejected.body).toBe(400);
      expect(executionCounts(database)).toEqual(before);
    }
    const injected = await app.inject({
      method: 'POST',
      url: '/api/runs',
      payload: {
        swarmId: 'team',
        versionId: 'team-v1',
        inputs: { input: 'hello' },
        swarm: { executionAvailable: true },
      },
    });
    expect(injected.statusCode).toBe(400);
    expect(injected.json().error.code).toBe('INVALID_REQUEST');
    expect(executionCounts(database)).toEqual(before);
  });

  it('starts pinned demo runs and exposes persisted lists, details and legal pause/resume/cancel actions', async () => {
    const { app, definitions, start } = await fixture();
    const created = await start();
    expect(created.statusCode, created.body).toBe(201);
    const run = created.json();
    expect(run.state).toBe('queued');
    expect(run.swarm).toEqual({ definitionId: 'team', versionId: 'team-v1' });
    expect(run.agentVersions).toEqual([
      { nodeId: 'worker-node', definition: { definitionId: 'worker', versionId: 'worker-v1' } },
    ]);
    // Editing the owner after start cannot change the persisted execution snapshot.
    const draft = definitions.editPublishedAgent('worker', 'worker-v1', 1);
    definitions.updateAgent({ ...draft, name: 'New draft name' }, 2);
    const listed = await app.inject('/api/runs?limit=1');
    expect(RunListResponseSchema.parse(listed.json()).items.map((item) => item.id)).toEqual([
      run.id,
    ]);
    const detailResponse = await app.inject(`/api/runs/${run.id}`);
    expect(detailResponse.headers['cache-control']).toBe('no-store');
    const detail = RunDetailResponseSchema.parse(detailResponse.json());
    expect(detail.sessions).toHaveLength(1);
    expect(detail.turns).toHaveLength(1);
    expect(detailResponse.json().snapshot.agents[0].name).toBe('Simulated worker');
    expect(detailResponse.json().snapshot.agents[0].versionId).toBe('worker-v1');
    const events = RunEventsResponseSchema.parse(
      (await app.inject(`/api/runs/${run.id}/events?limit=200`)).json(),
    );
    expect(events.items.some((event) => event.type === 'run.created')).toBe(true);
    for (const [action, expected] of [
      ['pause', 'paused'],
      ['resume', 'queued'],
      ['cancel', 'cancelled'],
    ]) {
      const response = await app.inject({ method: 'POST', url: `/api/runs/${run.id}/${action}` });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().state).toBe(expected);
    }
    const cancelled = RunDetailResponseSchema.parse(
      (await app.inject(`/api/runs/${run.id}`)).json(),
    );
    expect(cancelled.run.state).toBe('cancelled');
    expect(cancelled.turns.every((turn) => turn.state === 'cancelled')).toBe(true);
    const invalidResume = await app.inject({ method: 'POST', url: `/api/runs/${run.id}/resume` });
    expect(invalidResume.statusCode).toBeGreaterThanOrEqual(400);
  });

  it('runs the actual background worker through the simulated executor to a persisted final output', async () => {
    const { app, start } = await fixture({ executionWorker: true });
    const created = await start();
    expect(created.statusCode, created.body).toBe(201);
    const runId = created.json().id;
    let detail = RunDetailResponseSchema.parse((await app.inject(`/api/runs/${runId}`)).json());
    for (
      let attempt = 0;
      attempt < 150 && !['completed', 'failed', 'interrupted'].includes(detail.run.state);
      attempt++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      detail = RunDetailResponseSchema.parse((await app.inject(`/api/runs/${runId}`)).json());
    }
    expect(detail.run.state).toBe('completed');
    expect(detail.run.outputs).toEqual({ result: 'simulated result' });
    expect(detail.turns).toHaveLength(1);
    expect(detail.turns[0]?.state).toBe('completed');
    const createdEvent = detail.events.find((event) => event.type === 'run.created');
    expect(createdEvent?.payload).toMatchObject({ simulated: true });
  });
});
