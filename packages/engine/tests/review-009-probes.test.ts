import { fixtureAdapter } from './runtime-fixture.js';
import { validateSwarmDesign } from '../../shared/src/swarm-api.js';
import { afterEach, expect, it } from 'vitest';
import {
  openDatabase,
  DefinitionRepository,
  QueueRepository,
  type DatabaseContext,
} from '@swarm-studio/database';
import {
  type JsonObject,
  type RuntimeExecutor,
  type RuntimeInvocation,
  type RuntimeResult,
} from '@swarm-studio/domain';
import { ExecutionEngine } from '../src/execution-engine.js';

const timestamp = '2026-12-04T00:00:00.000Z';
const port = (id: string, direction: 'input' | 'output', rest: Record<string, unknown> = {}) => ({
  id,
  name: id,
  direction,
  schema: {},
  ...rest,
});
const contexts: DatabaseContext[] = [];
afterEach(() => {
  for (const db of contexts.splice(0)) db.close();
});
function fixture(
  options: {
    agents?: Record<string, unknown>[];
    controls?: Record<string, unknown>[];
    edges?: Record<string, unknown>[];
    inputs?: Record<string, unknown>[];
    outputs?: Record<string, unknown>[];
    policy?: Record<string, unknown>;
    channels?: Record<string, unknown>[];
    execute?: (input: RuntimeInvocation) => Promise<RuntimeResult>;
    runtime?: Partial<RuntimeExecutor>;
    clock?: () => number;
    path?: string;
  } = {},
) {
  const db = openDatabase(options.path ?? ':memory:');
  contexts.push(db);
  const definitions = new DefinitionRepository(db);
  const agents = (
    options.agents ?? [
      { id: 'a', inputPorts: [port('in', 'input')], outputPorts: [port('out', 'output')] },
    ]
  ).map((agent) => {
    definitions.createAgent({
      name: agent.id,
      state: 'draft',
      systemInstructions: 'Test fixture only',
      runtime: { runtimeId: 'test' },
      lifecycle: { completion: 'turn_complete' },
      metadata: { createdAt: timestamp, updatedAt: timestamp },
      ...agent,
    });
    return definitions.publishAgent(String(agent.id), 0, `${String(agent.id)}-v1`);
  });
  definitions.createSwarm({
    id: 'team',
    name: 'Test team',
    state: 'draft',
    agentNodes: agents.map((agent) => ({
      id: agent.id,
      kind: 'agent',
      definition: { definitionId: agent.id, versionId: agent.versionId },
    })),
    controlNodes: options.controls ?? [],
    dataConnections: options.edges ?? [],
    communicationChannels: options.channels ?? [],
    inputs: options.inputs ?? [
      { port: port('input', 'input'), targets: [{ nodeId: 'a', portId: 'in' }] },
    ],
    outputs: options.outputs ?? [
      { port: port('result', 'output'), source: { nodeId: 'a', portId: 'out' } },
    ],
    executionPolicy: { completion: 'outputs_ready', ...options.policy },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  const swarm = definitions.publishSwarm('team', 0, 'team-v1');
  const executor: RuntimeExecutor = {
    id: 'test',
    kind: 'test_demo',
    replaySafety: 'safe',
    execute:
      options.execute ??
      (async (input) => ({ outputs: { out: input.inputs.in ?? null }, completion: 'completed' })),
    ...options.runtime,
  };
  const engine = new ExecutionEngine(db, {
    adapters: [fixtureAdapter(executor)],
    ...(options.clock ? { clock: options.clock } : {}),
  });
  const start = (inputs: JsonObject = { input: 'hello' }) =>
    engine.startRun({ swarm, agents, inputs });
  return { db, definitions, engine, start, swarm, agents, executor };
}
async function drain(engine: ExecutionEngine, limit = 20) {
  for (let i = 0; i < limit; i++) {
    const tick = await engine.tick();
    if (!tick.claimed) break;
  }
}

it('review: recovery remains idempotent after uncertain reconciliation completes', async () => {
  let now = Date.parse(timestamp);
  const f = fixture({ clock: () => now, runtime: { kind: 'external', replaySafety: 'uncertain' } });
  const run = f.start();
  const queue = new QueueRepository(f.db);
  const lease = queue.claimNext({
    owner: 'crashed',
    now: new Date(now).toISOString(),
    leaseMs: 100,
    globalConcurrency: 4,
  })!;
  now += 100;
  f.engine.recover();
  f.engine.reconcile(run.id, {
    turnId: lease.job.turnId!,
    outcome: 'completed',
    outputs: { out: 'confirmed' },
  });
  await drain(f.engine);
  expect(f.engine.getRun(run.id).run.state).toBe('completed');
  expect(() => f.engine.recover()).not.toThrow();
});

it('review: all_terminal cannot ignore missing required inputs at unactivated nodes', async () => {
  const f = fixture({
    agents: [
      { id: 'a', inputPorts: [port('in', 'input')], outputPorts: [port('out', 'output')] },
      { id: 'b', inputPorts: [port('in', 'input')], outputPorts: [port('out', 'output')] },
    ],
    inputs: [
      { port: port('input', 'input'), targets: [{ nodeId: 'a', portId: 'in' }] },
      {
        port: port('later', 'input', { required: false }),
        targets: [{ nodeId: 'b', portId: 'in' }],
      },
    ],
    policy: { completion: 'all_terminal' },
    outputs: [],
  });
  const run = f.start();
  await drain(f.engine);
  expect(f.engine.getRun(run.id).run.state).not.toBe('completed');
});

it('review: all_terminal accepts an exclusive router path when the other branch is inapplicable', async () => {
  const f = fixture({
    agents: ['a', 'b'].map((id) => ({
      id,
      inputPorts: [port('in', 'input')],
      outputPorts: [port('out', 'output')],
    })),
    controls: [
      {
        id: 'router',
        name: 'router',
        kind: 'router',
        inputPorts: [port('in', 'input')],
        outputPorts: [
          port('yes', 'output', { required: false }),
          port('no', 'output', { required: false }),
        ],
        routes: [{ outputPortId: 'yes', condition: { op: 'boolean', path: '', value: true } }],
        fallbackPortId: 'no',
      },
    ],
    inputs: [{ port: port('input', 'input'), targets: [{ nodeId: 'router', portId: 'in' }] }],
    edges: [
      {
        id: 'yes-a',
        source: { nodeId: 'router', portId: 'yes' },
        target: { nodeId: 'a', portId: 'in' },
      },
      {
        id: 'no-b',
        source: { nodeId: 'router', portId: 'no' },
        target: { nodeId: 'b', portId: 'in' },
      },
    ],
    outputs: [],
    policy: { completion: 'all_terminal' },
  });
  expect(
    validateSwarmDesign(f.swarm, f.agents).filter((item) => item.severity === 'error'),
  ).toEqual([]);
  const run = f.start({ input: true });
  await drain(f.engine);
  expect(f.engine.getRun(run.id).turns.map((turn) => turn.nodeId)).toEqual(['a']);
  expect(f.engine.getRun(run.id).run.state).toBe('completed');
});
