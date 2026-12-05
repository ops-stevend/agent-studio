import { fixtureAdapter } from './runtime-fixture.js';
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  openDatabase,
  DefinitionRepository,
  RuntimeRepository,
  QueueRepository,
  ExecutionStore,
  type DatabaseContext,
} from '@swarm-studio/database';
import {
  type JsonObject,
  type RuntimeExecutor,
  type RuntimeInvocation,
  type RuntimeResult,
} from '@swarm-studio/domain';
import { ExecutionEngine } from '../src/execution-engine.js';
import { RuntimeExecutionError } from '../src/runtime-error.js';

const timestamp = '2026-12-04T00:00:00.000Z';
const port = (id: string, direction: 'input' | 'output', rest: Record<string, unknown> = {}) => ({
  id,
  name: id,
  direction,
  schema: {},
  ...rest,
});
const contexts: DatabaseContext[] = [];
const directories: string[] = [];
afterEach(() => {
  for (const db of contexts.splice(0)) db.close();
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});
function fixture(
  options: {
    agents?: Record<string, unknown>[];
    overrides?: Record<string, Record<string, unknown>>;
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
      overrides: options.overrides?.[agent.id] ?? {},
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
const edge = (
  id: string,
  source: string,
  sourcePort: string,
  target: string,
  targetPort: string,
  rest: Record<string, unknown> = {},
) => ({
  id,
  source: { nodeId: source, portId: sourcePort },
  target: { nodeId: target, portId: targetPort },
  ...rest,
});
async function drain(engine: ExecutionEngine, limit = 20) {
  for (let i = 0; i < limit; i++) {
    const tick = await engine.tick();
    if (!tick.claimed) break;
  }
}

describe('durable execution', () => {
  it('validates actual initial inputs and runs an immutable multi-node pipeline to exposed output', async () => {
    const f = fixture({
      agents: ['a', 'b'].map((id) => ({
        id,
        inputPorts: [port('in', 'input')],
        outputPorts: [port('out', 'output')],
      })),
      edges: [edge('ab', 'a', 'out', 'b', 'in')],
      outputs: [{ port: port('result', 'output'), source: { nodeId: 'b', portId: 'out' } }],
    });
    expect(() => f.start({})).toThrow('Missing required');
    const run = f.start();
    await drain(f.engine);
    const view = f.engine.getRun(run.id);
    expect(view.run.state).toBe('completed');
    expect(view.run.outputs).toEqual({ result: 'hello' });
    expect(view.turns).toHaveLength(2);
    expect(view.sessions.every((session) => session.state === 'completed')).toBe(true);
    expect(new ExecutionStore(f.db).get(run.id)?.snapshot.swarm.versionId).toBe('team-v1');
  });
  it('executes independent agents concurrently while preserving durable queued work', async () => {
    let active = 0;
    let peak = 0;
    const f = fixture({
      agents: ['a', 'b'].map((id) => ({
        id,
        inputPorts: [port('in', 'input')],
        outputPorts: [port('out', 'output')],
      })),
      inputs: [
        {
          port: port('input', 'input'),
          targets: ['a', 'b'].map((nodeId) => ({ nodeId, portId: 'in' })),
        },
      ],
      policy: { completion: 'all_terminal' },
      outputs: [],
      execute: async (input) => {
        active++;
        peak = Math.max(active, peak);
        await new Promise((resolve) => setTimeout(resolve, 15));
        active--;
        return { outputs: { out: input.inputs.in! }, completion: 'completed' };
      },
    });
    const run = f.start();
    expect(new QueueRepository(f.db).listJobs(run.id)).toHaveLength(2);
    await f.engine.tick();
    expect(peak).toBe(2);
    expect(f.engine.getRun(run.id).run.state).toBe('completed');
  });
  it('does not mix interleaved correlations and omits optional inputs', async () => {
    const invocations: RuntimeInvocation[] = [];
    const f = fixture({
      agents: [
        {
          id: 'a',
          inputPorts: [
            port('left', 'input'),
            port('right', 'input'),
            port('optional', 'input', { required: false }),
          ],
          outputPorts: [port('out', 'output')],
        },
      ],
      inputs: ['left', 'right'].map((id) => ({
        port: port(id, 'input', { required: false }),
        targets: [{ nodeId: 'a', portId: id }],
      })),
      execute: async (input) => {
        invocations.push(input);
        return { outputs: { out: input.inputs }, completion: 'completed' };
      },
    });
    const run = f.start({});
    f.engine.deliverInput(run.id, {
      correlationId: 'first',
      inputs: { left: 1 },
      idempotencyKey: 'first-left',
    });
    f.engine.deliverInput(run.id, {
      correlationId: 'second',
      inputs: { left: 2, right: 20 },
      idempotencyKey: 'second-both',
    });
    f.engine.deliverInput(run.id, {
      correlationId: 'first',
      inputs: { right: 10 },
      idempotencyKey: 'first-right',
    });
    await drain(f.engine);
    expect(invocations.map((input) => input.inputs)).toEqual([
      { left: 2, right: 20 },
      { left: 1, right: 10 },
    ]);
    expect(invocations.map((input) => input.correlationId)).toEqual(['second', 'first']);
  });
  it('pauses before claims, survives a new engine instance, and resumes persisted jobs', async () => {
    const f = fixture();
    const run = f.start();
    expect(f.engine.pause(run.id).state).toBe('paused');
    const engine = new ExecutionEngine(f.db, { adapters: [fixtureAdapter(f.executor)] });
    expect((await engine.tick()).claimed).toBe(0);
    expect(engine.getRun(run.id).run.state).toBe('paused');
    expect(engine.resume(run.id).state).toBe('queued');
    await drain(engine);
    expect(engine.getRun(run.id).run.state).toBe('completed');
  });
  it('drains an in-flight turn before completing a pause, and fences cancellation callbacks', async () => {
    let release!: () => void;
    let started!: () => void;
    let entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    const f = fixture({
      execute: async () => {
        await new Promise<void>((resolve) => {
          release = resolve;
          started();
        });
        return { outputs: { out: 'late' }, completion: 'completed' };
      },
    });
    const run = f.start();
    const ticking = f.engine.tick();
    await entered;
    expect(f.engine.pause(run.id).state).toBe('pausing');
    release();
    await ticking;
    expect(f.engine.getRun(run.id).run.state).toBe('paused');
    entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    const second = f.start();
    const pending = f.engine.tick();
    await entered;
    expect(f.engine.cancel(second.id).state).toBe('cancelled');
    release();
    await pending;
    expect(f.engine.getRun(second.id).run.outputs).toEqual({});
  });
  it('retries only known safe failures with bounded exponential backoff', async () => {
    let now = Date.parse(timestamp);
    let calls = 0;
    const f = fixture({
      clock: () => now,
      agents: [
        {
          id: 'a',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('out', 'output')],
          lifecycle: {
            retry: { maxAttempts: 3, initialDelayMs: 10, maxDelayMs: 100, backoff: 'exponential' },
          },
        },
      ],
      execute: async () => {
        calls++;
        if (calls < 3)
          throw new RuntimeExecutionError('Safe test failure', {
            code: 'test.retry',
            retryable: true,
            outcome: 'known',
          });
        return { outputs: { out: 'ok' }, completion: 'completed' };
      },
    });
    const run = f.start();
    await f.engine.tick();
    expect(calls).toBe(1);
    await f.engine.tick();
    expect(calls).toBe(1);
    now += 10;
    await f.engine.tick();
    expect(calls).toBe(2);
    now += 19;
    await f.engine.tick();
    expect(calls).toBe(2);
    now++;
    await f.engine.tick();
    expect(f.engine.getRun(run.id).run.state).toBe('completed');
    expect(calls).toBe(3);
  });
  it('interrupts uncertain outcomes without retrying an external effect', async () => {
    let calls = 0;
    const f = fixture({
      runtime: { kind: 'external', replaySafety: 'uncertain' },
      execute: async () => {
        calls++;
        throw new RuntimeExecutionError('Outcome unknown', {
          code: 'test.uncertain',
          retryable: true,
          outcome: 'uncertain',
        });
      },
    });
    const run = f.start();
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.state).toBe('interrupted');
    expect(calls).toBe(1);
    expect(f.engine.getRun(run.id).turns[0]?.state).toBe('interrupted');
  });
  it('bounds feedback loops and does not manufacture success from an available output', async () => {
    const f = fixture({
      edges: [edge('loop', 'a', 'out', 'a', 'in')],
      policy: { completion: 'outputs_ready', maxNodeActivations: 3 },
    });
    const run = f.start();
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.outputs).toEqual({ result: 'hello' });
    expect(f.engine.getRun(run.id).run.state).toBe('failed');
    expect(
      f.engine.getRun(run.id).diagnostics.some((item) => item.code === 'limit.activations'),
    ).toBe(true);
  });
  it('deduplicates manual public input deliveries before creating logical turns', async () => {
    const f = fixture({
      agents: [
        {
          id: 'a',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('out', 'output')],
          activation: { mode: 'manual' },
        },
      ],
    });
    const run = f.start();
    const input = {
      correlationId: 'manual',
      inputs: { input: 'second' },
      idempotencyKey: 'deliver',
    };
    f.engine.deliverInput(run.id, input);
    f.engine.deliverInput(run.id, input);
    expect(() =>
      f.engine.deliverInput(run.id, { ...input, inputs: { input: 'different' } }),
    ).toThrow();
    f.engine.activate(run.id, { nodeId: 'a', correlationId: 'manual', idempotencyKey: 'activate' });
    await drain(f.engine);
    expect(f.engine.getRun(run.id).turns).toHaveLength(1);
    expect(f.engine.getRun(run.id).run.state).toBe('waiting_for_input'); // initial required bundle still awaits its manual trigger
  });
  it('routes conditionally and joins matching parallel results', async () => {
    const f = fixture({
      agents: [],
      controls: [
        {
          id: 'router',
          name: 'router',
          kind: 'router',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('yes', 'output'), port('no', 'output')],
          routes: [{ outputPortId: 'yes', condition: { op: 'boolean', path: '', value: true } }],
          fallbackPortId: 'no',
        },
        {
          id: 'join',
          name: 'join',
          kind: 'join',
          inputPorts: [port('left', 'input'), port('right', 'input')],
          outputPorts: [port('out', 'output')],
          correlation: 'same_correlation',
          timeoutMs: 1000,
          onTimeout: 'fail',
        },
      ],
      inputs: [
        {
          port: port('input', 'input'),
          targets: [
            { nodeId: 'router', portId: 'in' },
            { nodeId: 'join', portId: 'right' },
          ],
        },
      ],
      edges: [edge('yes', 'router', 'yes', 'join', 'left')],
      outputs: [{ port: port('result', 'output'), source: { nodeId: 'join', portId: 'out' } }],
    });
    const run = f.start({ input: true });
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.state).toBe('completed');
    expect(f.engine.getRun(run.id).run.outputs).toEqual({ result: { left: true, right: true } });
  });
  it('keeps partial joins pending until durable timeout and then fails', async () => {
    let now = Date.parse(timestamp);
    const f = fixture({
      clock: () => now,
      agents: [],
      controls: [
        {
          id: 'join',
          name: 'join',
          kind: 'join',
          inputPorts: [port('left', 'input'), port('right', 'input')],
          outputPorts: [port('out', 'output')],
          correlation: 'same_correlation',
          timeoutMs: 100,
          onTimeout: 'fail',
        },
      ],
      inputs: [{ port: port('input', 'input'), targets: [{ nodeId: 'join', portId: 'left' }] }],
      outputs: [{ port: port('result', 'output'), source: { nodeId: 'join', portId: 'out' } }],
    });
    const run = f.start();
    await f.engine.tick();
    expect(f.engine.getRun(run.id).run.state).toBe('running');
    now += 100;
    await f.engine.tick();
    expect(f.engine.getRun(run.id).run.state).toBe('failed');
  });
  it('requires exact operation-bound approval and rejects replay after consumption', async () => {
    const f = fixture({
      agents: [],
      controls: [
        {
          id: 'approval',
          name: 'approval',
          kind: 'human_approval',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('out', 'output')],
          prompt: 'Approve this fixture',
          timeoutMs: 10000,
          onTimeout: 'fail',
        },
      ],
      inputs: [{ port: port('input', 'input'), targets: [{ nodeId: 'approval', portId: 'in' }] }],
      outputs: [{ port: port('result', 'output'), source: { nodeId: 'approval', portId: 'out' } }],
    });
    const run = f.start();
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.state).toBe('waiting_for_approval');
    const approvals = JSON.parse(
      f.db.sqlite
        .prepare('SELECT value FROM approvals WHERE run_id = ?')
        .pluck()
        .get(run.id) as string,
    ) as { id: string; operation: { fingerprint: string } };
    expect(() =>
      f.engine.resolveApproval(run.id, {
        approvalId: approvals.id,
        fingerprint: 'wrong',
        decision: 'approve',
      }),
    ).toThrow();
    f.engine.resolveApproval(run.id, {
      approvalId: approvals.id,
      fingerprint: approvals.operation.fingerprint,
      decision: 'approve',
    });
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.state).toBe('completed');
    expect(() =>
      f.engine.resolveApproval(run.id, {
        approvalId: approvals.id,
        fingerprint: approvals.operation.fingerprint,
        decision: 'approve',
      }),
    ).toThrow();
  });
  it('serializes turns in a single session and respects per-run concurrency', async () => {
    let active = 0;
    let peak = 0;
    const f = fixture({
      policy: { completion: 'all_terminal', limits: { maxConcurrency: 1 } },
      execute: async (input) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active--;
        return { outputs: { out: input.inputs.in! }, completion: 'completed' };
      },
    });
    const run = f.start();
    f.engine.deliverInput(run.id, {
      correlationId: 'second',
      inputs: { input: 'second' },
      idempotencyKey: 'second',
    });
    expect((await f.engine.tick()).claimed).toBe(1);
    expect(f.engine.getRun(run.id).run.state).toBe('running');
    await drain(f.engine);
    expect(peak).toBe(1);
    expect(f.engine.getRun(run.id).turns).toHaveLength(2);
  });
  it('requeues expired safe work using persisted sequence and retry limits', async () => {
    let now = Date.parse(timestamp);
    const f = fixture({
      clock: () => now,
      agents: [
        {
          id: 'a',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('out', 'output')],
          lifecycle: { retry: { maxAttempts: 2 } },
        },
      ],
    });
    const run = f.start();
    const queue = new QueueRepository(f.db);
    queue.claimNext({
      owner: 'crashed',
      now: new Date(now).toISOString(),
      leaseMs: 100,
      globalConcurrency: 4,
    });
    now += 100;
    const restarted = new ExecutionEngine(f.db, {
      adapters: [fixtureAdapter(f.executor)],
      clock: () => now,
    });
    expect(restarted.recover()).toEqual({ requeued: 1, interrupted: 0 });
    await drain(restarted);
    expect(restarted.getRun(run.id).run.state).toBe('completed');
    expect(restarted.getRun(run.id).turns).toHaveLength(1);
    expect(queue.listJobs(run.id)[0]?.attempts).toBe(2);
  });
  it('persists uncertain recovery for explicit reconciliation and never invokes again', async () => {
    let now = Date.parse(timestamp);
    let calls = 0;
    const f = fixture({
      clock: () => now,
      runtime: { kind: 'external', replaySafety: 'uncertain' },
      execute: async () => {
        calls++;
        return { outputs: { out: 'unexpected' }, completion: 'completed' };
      },
    });
    const run = f.start();
    const queue = new QueueRepository(f.db);
    const lease = queue.claimNext({
      owner: 'crashed',
      now: new Date(now).toISOString(),
      leaseMs: 100,
      globalConcurrency: 4,
    })!;
    const runtime = new RuntimeRepository(f.db);
    const turn = runtime.getVersioned('agent_turn', lease.job.turnId!)!;
    runtime.update('agent_turn', { ...turn.value, state: 'running' }, turn.revision);
    const session = runtime.getVersioned('agent_session', lease.job.sessionId!)!;
    runtime.update('agent_session', { ...session.value, state: 'running' }, session.revision);
    now += 100;
    expect(f.engine.recover()).toEqual({ requeued: 0, interrupted: 1 });
    await f.engine.tick();
    expect(calls).toBe(0);
    expect(f.engine.getRun(run.id).run.state).toBe('interrupted');
    expect(() =>
      f.engine.reconcile(run.id, {
        turnId: 'wrong',
        outcome: 'completed',
        outputs: { out: 'confirmed' },
      }),
    ).toThrow();
    f.engine.reconcile(run.id, {
      turnId: turn.value.id,
      outcome: 'completed',
      outputs: { out: 'confirmed' },
    });
    await f.engine.tick();
    expect(f.engine.getRun(run.id).run.state).toBe('completed');
    expect(f.engine.getRun(run.id).run.outputs).toEqual({ result: 'confirmed' });
    expect(calls).toBe(0);
  });
  it('persists authorized message delivery once and activates an input-free recipient', async () => {
    const f = fixture({
      agents: [
        { id: 'a', inputPorts: [port('in', 'input')], outputPorts: [port('out', 'output')] },
        {
          id: 'b',
          inputPorts: [],
          outputPorts: [port('out', 'output')],
          activation: { mode: 'message' },
        },
      ],
      channels: [
        {
          id: 'ab',
          senderId: 'a',
          recipientId: 'b',
          allowedMessageTypes: ['status_update'],
          approval: 'never',
          activatesRecipient: true,
        },
      ],
      outputs: [{ port: port('result', 'output'), source: { nodeId: 'b', portId: 'out' } }],
      execute: async (input) =>
        input.agent.id === 'a'
          ? {
              outputs: { out: 'sent' },
              messages: [{ recipientNodeId: 'b', type: 'status_update', payload: 'payload' }],
              completion: 'completed',
            }
          : { outputs: { out: input.messages[0]!.payload }, completion: 'completed' },
    });
    const run = f.start();
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.state).toBe('completed');
    expect(new QueueRepository(f.db).listMessages(run.id).items).toHaveLength(1);
    expect(f.engine.getRun(run.id).run.outputs).toEqual({ result: 'payload' });
  });
  it('does not grant communication permission through typed data connections', async () => {
    const f = fixture({
      agents: ['a', 'b'].map((id) => ({
        id,
        inputPorts: [port('in', 'input')],
        outputPorts: [port('out', 'output')],
      })),
      edges: [edge('ab', 'a', 'out', 'b', 'in')],
      execute: async () => ({
        outputs: { out: 'value' },
        messages: [{ recipientNodeId: 'b', type: 'status_update', payload: 'unauthorized' }],
        completion: 'completed',
      }),
    });
    const run = f.start();
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.state).toBe('failed');
    expect(new QueueRepository(f.db).listMessages(run.id).items).toHaveLength(0);
    expect(f.engine.getRun(run.id).run.outputs).toEqual({}); // whole result transaction rolled back
  });
  it('fails a stalled graph instead of treating an empty queue as completion', async () => {
    const f = fixture({
      agents: [],
      controls: [
        {
          id: 'router',
          name: 'router',
          kind: 'router',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('out', 'output')],
          routes: [{ outputPortId: 'out', condition: { op: 'boolean', path: '', value: true } }],
        },
      ],
      inputs: [{ port: port('input', 'input'), targets: [{ nodeId: 'router', portId: 'in' }] }],
      outputs: [{ port: port('result', 'output'), source: { nodeId: 'router', portId: 'out' } }],
    });
    const run = f.start({ input: false });
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.state).toBe('failed');
    expect(f.engine.getRun(run.id).diagnostics.some((item) => item.code === 'run.deadlock')).toBe(
      true,
    );
  });
  it('seeds defaults once, preserves explicit null, and rejects malformed runtime output transactionally', async () => {
    const invocations: RuntimeInvocation[] = [];
    const f = fixture({
      agents: [
        {
          id: 'a',
          inputPorts: [port('in', 'input', { default: null, schema: { type: 'null' } })],
          outputPorts: [port('out', 'output', { schema: { type: 'string' } })],
        },
      ],
      inputs: [],
      execute: async (input) => {
        invocations.push(input);
        return { outputs: { out: 1 }, completion: 'completed' };
      },
    });
    const run = f.start({});
    await drain(f.engine);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.inputs).toEqual({ in: null });
    expect(f.engine.getRun(run.id).run.state).toBe('failed');
    expect(f.engine.getRun(run.id).run.outputs).toEqual({});
  });

  it('recovers a real on-disk checkpoint after closing and reopening SQLite', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'swarm-engine-'));
    directories.push(directory);
    const path = join(directory, 'studio.sqlite');
    const f = fixture({ path });
    const run = f.start();
    f.engine.pause(run.id);
    f.db.close();
    const reopened = openDatabase(path);
    contexts.push(reopened);
    const engine = new ExecutionEngine(reopened, { adapters: [fixtureAdapter(f.executor)] });
    expect(engine.getRun(run.id).run.state).toBe('paused');
    engine.resume(run.id);
    await drain(engine);
    expect(engine.getRun(run.id).run.outputs).toEqual({ result: 'hello' });
    expect(engine.getRun(run.id).run.state).toBe('completed');
  });
  it('executes a seeded feedback cycle for three iterations before its declared End', async () => {
    const f = fixture({
      controls: [
        {
          id: 'router',
          name: 'router',
          kind: 'router',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('again', 'output'), port('done', 'output')],
          routes: [{ outputPortId: 'again', condition: { op: 'lt', path: '', value: 3 } }],
          fallbackPortId: 'done',
        },
        {
          id: 'end',
          name: 'end',
          kind: 'end',
          inputPorts: [port('in', 'input')],
          outputPorts: [],
          outcome: 'completed',
        },
      ],
      edges: [
        edge('ar', 'a', 'out', 'router', 'in'),
        edge('ra', 'router', 'again', 'a', 'in'),
        edge('re', 'router', 'done', 'end', 'in'),
      ],
      policy: { completion: 'end_node' },
      execute: async (input) => ({ outputs: { out: input.turnIndex }, completion: 'completed' }),
    });
    const run = f.start();
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.state).toBe('completed');
    expect(f.engine.getRun(run.id).turns).toHaveLength(3);
    expect(f.engine.getRun(run.id).run.outputs).toEqual({ result: 3 });
  });
  it('leases and fences a duplicate worker without duplicating logical message delivery', async () => {
    let now = Date.parse(timestamp);
    let release!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    let senderCalls = 0;
    const f = fixture({
      clock: () => now,
      agents: [
        {
          id: 'a',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('out', 'output')],
          lifecycle: { retry: { maxAttempts: 2 } },
        },
        {
          id: 'b',
          inputPorts: [],
          outputPorts: [port('out', 'output')],
          activation: { mode: 'message' },
        },
      ],
      channels: [
        {
          id: 'ab',
          senderId: 'a',
          recipientId: 'b',
          allowedMessageTypes: ['status_update'],
          approval: 'never',
          activatesRecipient: true,
        },
      ],
      outputs: [{ port: port('result', 'output'), source: { nodeId: 'b', portId: 'out' } }],
      execute: async (input) => {
        if (input.agent.id === 'b')
          return { outputs: { out: 'received' }, completion: 'completed' };
        if (++senderCalls === 1)
          await new Promise<void>((resolve) => {
            release = resolve;
            started();
          });
        return {
          outputs: { out: 'sent' },
          messages: [
            { recipientNodeId: 'b', type: 'status_update', payload: 'one logical message' },
          ],
          completion: 'completed',
        };
      },
    });
    const run = f.start();
    const oldWorker = f.engine.tick();
    await entered;
    now += 30_000;
    const restarted = new ExecutionEngine(f.db, {
      adapters: [fixtureAdapter(f.executor)],
      clock: () => now,
    });
    expect(restarted.recover().requeued).toBe(1);
    await drain(restarted);
    release();
    await oldWorker;
    expect(restarted.getRun(run.id).run.state).toBe('completed');
    expect(new QueueRepository(f.db).listMessages(run.id).items).toHaveLength(1);
    expect(
      restarted.getRun(run.id).events.filter((event) => event.type === 'message.accepted'),
    ).toHaveLength(1);
  });
  it('emits partial join bundles only after the persisted deadline', async () => {
    let now = Date.parse(timestamp);
    const f = fixture({
      clock: () => now,
      agents: [],
      controls: [
        {
          id: 'join',
          name: 'join',
          kind: 'join',
          inputPorts: [port('left', 'input'), port('right', 'input')],
          outputPorts: [port('out', 'output')],
          correlation: 'same_correlation',
          timeoutMs: 100,
          onTimeout: 'emit_partial',
        },
      ],
      inputs: [{ port: port('input', 'input'), targets: [{ nodeId: 'join', portId: 'left' }] }],
      outputs: [{ port: port('result', 'output'), source: { nodeId: 'join', portId: 'out' } }],
    });
    const run = f.start();
    now += 99;
    expect((await f.engine.tick()).claimed).toBe(0);
    now++;
    await f.engine.tick();
    expect(f.engine.getRun(run.id).run.state).toBe('completed');
    expect(f.engine.getRun(run.id).run.outputs).toEqual({ result: { left: 'hello' } });
  });
  it('rejects unsupported accounting in effective instance overrides before creating any run', () => {
    const f = fixture({ overrides: { a: { limits: { maxTokens: 20 } } } });
    expect(() => f.start()).toThrow('usage-reporting runtime');
    expect(new RuntimeRepository(f.db).list('swarm_run').items).toEqual([]);
  });
  it('holds later session turns behind a retry backoff', async () => {
    let now = Date.parse(timestamp);
    const order: string[] = [];
    const f = fixture({
      clock: () => now,
      policy: { completion: 'all_terminal' },
      agents: [
        {
          id: 'a',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('out', 'output')],
          lifecycle: { retry: { maxAttempts: 2, initialDelayMs: 100 } },
        },
      ],
      execute: async (input) => {
        order.push(`${input.turnIndex}:${input.attempt}`);
        if (input.turnIndex === 1 && input.attempt === 1)
          throw new RuntimeExecutionError('Retry first', {
            code: 'test.retry',
            retryable: true,
            outcome: 'known',
          });
        return { outputs: { out: input.inputs.in! }, completion: 'completed' };
      },
    });
    const run = f.start();
    f.engine.deliverInput(run.id, {
      correlationId: 'second',
      inputs: { input: 'second' },
      idempotencyKey: 'second',
    });
    await f.engine.tick();
    expect(order).toEqual(['1:1']);
    expect((await f.engine.tick()).claimed).toBe(0);
    now += 100;
    await drain(f.engine);
    expect(order).toEqual(['1:1', '1:2', '2:1']);
    expect(f.engine.getRun(run.id).run.state).toBe('completed');
  });
  it('does not skip manual obligations on an unselected router branch', async () => {
    const f = fixture({
      agents: [
        {
          id: 'a',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('out', 'output')],
          activation: { mode: 'manual' },
        },
      ],
      controls: [
        {
          id: 'router',
          name: 'router',
          kind: 'router',
          inputPorts: [port('in', 'input')],
          outputPorts: [port('yes', 'output')],
          routes: [{ outputPortId: 'yes', condition: { op: 'boolean', path: '', value: true } }],
        },
      ],
      inputs: [{ port: port('input', 'input'), targets: [{ nodeId: 'router', portId: 'in' }] }],
      edges: [edge('ra', 'router', 'yes', 'a', 'in')],
      outputs: [],
      policy: { completion: 'all_terminal' },
    });
    const run = f.start({ input: false });
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.state).toBe('waiting_for_input');
    expect(f.engine.getRun(run.id).events.some((event) => event.type === 'node.skipped')).toBe(
      false,
    );
  });
  it('skips a wholly dormant feedback component only with closed external-source evidence', async () => {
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
          outputPorts: [port('yes', 'output')],
          routes: [{ outputPortId: 'yes', condition: { op: 'boolean', path: '', value: true } }],
        },
      ],
      inputs: [{ port: port('input', 'input'), targets: [{ nodeId: 'router', portId: 'in' }] }],
      edges: [
        edge('ra', 'router', 'yes', 'a', 'in'),
        edge('ab', 'a', 'out', 'b', 'in'),
        edge('ba', 'b', 'out', 'a', 'in'),
      ],
      outputs: [],
      policy: { completion: 'all_terminal' },
    });
    const run = f.start({ input: false });
    await drain(f.engine);
    expect(f.engine.getRun(run.id).run.state).toBe('completed');
    expect(
      f.engine
        .getRun(run.id)
        .events.filter((event) => event.type === 'node.skipped')
        .map((event) => event.payload.nodeId)
        .sort(),
    ).toEqual(['a', 'b']);
  });
});
