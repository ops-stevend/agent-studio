import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DefinitionRepository,
  ProviderSessionRepository,
  QueueRepository,
  RuntimeRepository,
  openDatabase,
  type DatabaseContext,
} from '@swarm-studio/database';
import type { RuntimeAdapter, RuntimeResult } from '@swarm-studio/domain';
import { ExecutionEngine } from '../src/execution-engine.js';
import { fixtureAdapter } from './runtime-fixture.js';
const timestamp = '2026-12-04T00:00:00.000Z';
const databases = new Set<DatabaseContext>();
afterEach(() => {
  vi.useRealTimers();
  for (const db of databases) db.close();
  databases.clear();
});
function setup(
  adapter: RuntimeAdapter,
  options: { path?: string; persistent?: boolean; maxDurationMs?: number } = {},
) {
  const db = openDatabase(options.path ?? ':memory:');
  databases.add(db);
  const definitions = new DefinitionRepository(db);
  definitions.createAgent({
    id: 'a',
    state: 'draft',
    name: 'Controlled fixture agent',
    systemInstructions: 'Test fixture',
    runtime: { runtimeId: adapter.id },
    memory: { mode: options.persistent === false ? 'stateless' : 'session' },
    activation: { mode: 'required_inputs', allowReactivation: true },
    inputPorts: [],
    outputPorts: [
      {
        id: 'answer',
        name: 'Answer',
        direction: 'output',
        required: false,
        schema: { type: 'string' },
      },
    ],
    limits: { maxDurationMs: options.maxDurationMs ?? 600000 },
    lifecycle: { retry: { maxAttempts: 1 } },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  const agent = definitions.publishAgent('a', 0, 'a-v1');
  definitions.createSwarm({
    id: 'team',
    state: 'draft',
    name: 'Controlled runtime lifecycle',
    agentNodes: [
      { id: 'a', kind: 'agent', definition: { definitionId: 'a', versionId: agent.versionId } },
    ],
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  const swarm = definitions.publishSwarm('team', 0, 'team-v1');
  const engine = new ExecutionEngine(db, {
    adapters: [adapter],
    clock: () => Date.parse(timestamp),
  });
  const run = engine.startRun({ swarm, agents: [agent], inputs: {} });
  return {
    db,
    engine,
    run,
    agent,
    swarm,
    provider: new ProviderSessionRepository(db),
    queue: new QueueRepository(db),
    runtime: new RuntimeRepository(db),
  };
}

const usage = {
  inputTokens: { status: 'actual' as const, value: 11 },
  outputTokens: { status: 'actual' as const, value: 7 },
  costUsd: { status: 'unavailable' as const, value: null },
};
describe('independent SWARM-011 accounting probes', () => {
  it.each([false, true])(
    'preserves known usage when malformed final action is rejected (streaming=%s)',
    async (streaming) => {
      const result = {
        outputs: {},
        completion: 'completed',
        usage,
        actions: [{ type: 'forged_unknown_action' }],
      } as unknown as RuntimeResult;
      const adapter = fixtureAdapter({
        id: 'probe',
        kind: 'test_demo',
        replaySafety: 'safe',
        execute: async () => result,
      });
      adapter.metadata.capabilities.usage = true;
      adapter.getUsage = async () => usage;
      adapter.metadata.capabilities.streaming = streaming;
      if (streaming)
        adapter.executeStream = async function* () {
          yield { type: 'result', result };
        };
      const f = setup(adapter, { persistent: false });
      await f.engine.tick();
      expect(f.engine.getRun(f.run.id).run.state).toBe('failed');
      expect(f.runtime.list('usage_record', { runId: f.run.id }).items).toHaveLength(1);
    },
  );
});

it('distinguishes an actual lifecycle deadline from caller cancellation', async () => {
  vi.useFakeTimers();
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const adapter = fixtureAdapter({
    id: 'deadline',
    kind: 'test_demo',
    replaySafety: 'safe',
    execute: async () => ({ outputs: {}, completion: 'completed' }),
  });
  adapter.createSession = async () => {
    started();
    return new Promise(() => undefined);
  };
  const f = setup(adapter, { persistent: false, maxDurationMs: 10 });
  const tick = f.engine.tick();
  await ready;
  await vi.advanceTimersByTimeAsync(11);
  await tick;
  expect(f.engine.getRun(f.run.id).run.failure?.code).toMatch(/timeout|timed_out/);
});
