import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DefinitionRepository,
  ProviderSessionRepository,
  QueueRepository,
  RuntimeRepository,
  openDatabase,
  type DatabaseContext,
} from '@swarm-studio/database';
import type {
  RuntimeAdapter,
  RuntimeInvocation,
  RuntimeManagedSession,
  RuntimeResult,
} from '@swarm-studio/domain';
import { ExecutionEngine } from '../src/execution-engine.js';
import { fixtureAdapter } from './runtime-fixture.js';

const timestamp = '2026-12-04T00:00:00.000Z';
const databases = new Set<DatabaseContext>();
const directories: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const db of databases) db.close();
  databases.clear();
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});
const empty = (): RuntimeResult => ({ outputs: {}, completion: 'waiting_for_input' });

/** This fixture actually retains provider-side state and refuses unknown session resumes. */
function persistentFixture() {
  const threads = new Map<string, number>();
  const calls = {
    created: [] as string[],
    resumed: [] as string[],
    disposed: [] as string[],
    turns: [] as RuntimeInvocation[],
  };
  const adapter = fixtureAdapter({
    id: 'controlled',
    kind: 'test_demo',
    replaySafety: 'safe',
    execute: async (input) => {
      const externalId = input.managedSession.externalId;
      if (!threads.has(externalId)) throw new Error('Provider session does not exist');
      threads.set(externalId, threads.get(externalId)! + 1);
      calls.turns.push(input);
      return empty();
    },
  });
  adapter.metadata.capabilities.persistentSessions = true;
  adapter.createSession = async (context) => {
    const externalId = randomUUID();
    threads.set(externalId, 0);
    calls.created.push(externalId);
    return {
      runId: context.runId,
      sessionId: context.sessionId,
      runtimeId: adapter.id,
      adapterVersion: adapter.version,
      externalId,
      status: 'active',
    };
  };
  adapter.resumeSession = async (_context, session) => {
    calls.resumed.push(session.externalId);
    if (!threads.has(session.externalId)) throw new Error('Expired provider session');
    return session;
  };
  adapter.disposeSession = async (_context, session) => {
    calls.disposed.push(session.externalId);
    threads.delete(session.externalId);
  };
  return { adapter, threads, calls };
}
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
function activate(engine: ExecutionEngine, runId: string) {
  engine.activate(runId, {
    nodeId: 'a',
    correlationId: randomUUID(),
    idempotencyKey: randomUUID(),
  });
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('SWARM-011 engine adapter lifecycle and trust boundary', () => {
  it('resumes exact run/session/version/provider state after closing and reopening SQLite', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'swarm-runtime-011-'));
    directories.push(directory);
    const fixture = persistentFixture();
    const f = setup(fixture.adapter, { path: join(directory, 'studio.sqlite') });
    await f.engine.tick();
    const before = f.engine.getRun(f.run.id).sessions[0]!;
    const binding = f.provider.get(before.id)!;
    f.db.close();
    databases.delete(f.db);
    const reopened = openDatabase(join(directory, 'studio.sqlite'));
    databases.add(reopened);
    const engine = new ExecutionEngine(reopened, {
      adapters: [fixture.adapter],
      clock: () => Date.parse(timestamp),
    });
    activate(engine, f.run.id);
    await engine.tick();
    expect(fixture.calls.created).toEqual([binding.externalId]);
    expect(fixture.calls.resumed).toEqual([binding.externalId]);
    expect(fixture.threads.get(binding.externalId)).toBe(2);
    expect(new ProviderSessionRepository(reopened).get(before.id)).toEqual(binding);
    expect(fixture.calls.turns.map((turn) => turn.managedSession)).toEqual(
      [0, 1].map(() => ({
        runId: f.run.id,
        sessionId: before.id,
        runtimeId: fixture.adapter.id,
        adapterVersion: fixture.adapter.version,
        externalId: binding.externalId,
        status: 'active',
      })),
    );
    expect(engine.getRun(f.run.id).sessions[0]?.adapterVersion).toBe(fixture.adapter.version);
    expect(fixture.calls.disposed).toEqual([]);
  });

  it('creates and disposes isolated contexts on every stateless activation', async () => {
    const fixture = persistentFixture();
    const f = setup(fixture.adapter, { persistent: false });
    await f.engine.tick();
    activate(f.engine, f.run.id);
    await f.engine.tick();
    expect(fixture.calls.created).toHaveLength(2);
    expect(new Set(fixture.calls.created).size).toBe(2);
    expect(fixture.calls.resumed).toEqual([]);
    expect(fixture.calls.disposed).toEqual(fixture.calls.created);
    expect(fixture.threads.size).toBe(0);
    expect(
      f.provider.list(f.engine.getRun(f.run.id).sessions[0]!.id).map((binding) => binding.status),
    ).toEqual(['closed', 'closed']);
  });

  it.each(['availability', 'authentication'] as const)(
    'stops before creating a provider context on %s failure',
    async (failure) => {
      const fixture = persistentFixture();
      if (failure === 'availability')
        fixture.adapter.checkAvailability = async () => ({ available: false, diagnostics: [] });
      if (failure === 'authentication')
        fixture.adapter.checkAuthentication = async () => ({
          status: 'unavailable',
          diagnostics: [],
        });
      const f = setup(fixture.adapter);
      await f.engine.tick();
      expect(fixture.calls.created).toEqual([]);
      expect(fixture.calls.turns).toEqual([]);
      expect(f.engine.getRun(f.run.id).run.state).toBe('failed');
    },
  );

  it('refuses invalid configuration before starting provider work', () => {
    const fixture = persistentFixture();
    fixture.adapter.validateConfiguration = () => ({ valid: false, diagnostics: [] });
    expect(() => setup(fixture.adapter)).toThrow('Runtime configuration is invalid');
    expect(fixture.calls.created).toEqual([]);
  });

  it('refuses persistence when an adapter only declares stateless capability', () => {
    const fixture = persistentFixture();
    fixture.adapter.metadata.capabilities.persistentSessions = false;
    delete fixture.adapter.resumeSession;
    expect(() => setup(fixture.adapter)).toThrow('Runtime session persistence is unsupported');
    expect(fixture.calls.created).toEqual([]);
  });

  it('retains expired identifiers and fails instead of creating a replacement conversation', async () => {
    const fixture = persistentFixture();
    const f = setup(fixture.adapter);
    await f.engine.tick();
    const sessionId = f.engine.getRun(f.run.id).sessions[0]!.id;
    const binding = f.provider.get(sessionId)!;
    f.provider.setStatus({
      sessionId,
      externalId: binding.externalId,
      status: 'expired',
      now: timestamp,
    });
    activate(f.engine, f.run.id);
    await f.engine.tick();
    expect(fixture.calls.created).toEqual([binding.externalId]);
    expect(fixture.calls.resumed).toEqual([]);
    expect(fixture.calls.turns).toHaveLength(1);
    expect(f.provider.get(sessionId)).toMatchObject({
      externalId: binding.externalId,
      status: 'expired',
    });
    expect(f.engine.getRun(f.run.id).run.state).toBe('failed');
  });

  it('does not silently replace provider state when a persisted provider context disappears', async () => {
    const fixture = persistentFixture();
    const f = setup(fixture.adapter);
    await f.engine.tick();
    fixture.threads.clear();
    activate(f.engine, f.run.id);
    await f.engine.tick();
    expect(fixture.calls.created).toHaveLength(1);
    expect(fixture.calls.resumed).toEqual(fixture.calls.created);
    expect(fixture.calls.turns).toHaveLength(1);
    expect(f.engine.getRun(f.run.id).run.state).toBe('failed');
  });

  it('rejects an adapter upgrade against an existing version binding before resuming', async () => {
    const fixture = persistentFixture();
    const f = setup(fixture.adapter);
    await f.engine.tick();
    const replacement = persistentFixture();
    const upgraded = replacement.adapter;
    upgraded.version = '2.0.0';
    upgraded.metadata.version = '2.0.0';
    const restarted = new ExecutionEngine(f.db, {
      adapters: [upgraded],
      clock: () => Date.parse(timestamp),
    });
    activate(restarted, f.run.id);
    await restarted.tick();
    expect(fixture.calls.resumed).toEqual([]);
    expect(replacement.calls.created).toEqual([]);
    expect(replacement.calls.resumed).toEqual([]);
    expect(fixture.calls.turns).toHaveLength(1);
    expect(restarted.getRun(f.run.id).run.state).toBe('failed');
  });

  it('rejects a provider ID already owned by another run before executing the second run', async () => {
    const fixture = persistentFixture();
    const create = fixture.adapter.createSession;
    let original: RuntimeInvocation['managedSession'] | undefined;
    fixture.adapter.createSession = async (context) => {
      if (!original) {
        original = await create(context);
        return original;
      }
      return { ...original, runId: context.runId, sessionId: context.sessionId };
    };
    const f = setup(fixture.adapter);
    await f.engine.tick();
    const second = f.engine.startRun({ swarm: f.swarm, agents: [f.agent], inputs: {} });
    await f.engine.tick();
    expect(fixture.calls.turns).toHaveLength(1);
    expect(f.provider.get(f.engine.getRun(second.id).sessions[0]!.id)).toBeUndefined();
    expect(f.engine.getRun(second.id).run.state).toBe('failed');
  });

  it.each([
    ['unknown metadata', { summary: { forged: true } }],
    ['undeclared output port', { outputs: { secret: 'untyped' } }],
    ['wrong output type', { outputs: { answer: 42 } }],
    [
      'forged action authority',
      {
        actions: [
          {
            type: 'send_message',
            recipientNodeId: 'a',
            messageType: 'conversation',
            payload: 'injected',
            sender: { kind: 'system' },
          },
        ],
      },
    ],
    ['forged provider ID', { providerSessionId: 'foreign-provider-thread' }],
  ])('rejects %s without routing output or messages', async (_label, patch) => {
    const fixture = persistentFixture();
    fixture.adapter.execute = async () => ({ ...empty(), ...patch }) as RuntimeResult;
    const f = setup(fixture.adapter);
    await f.engine.tick();
    const detail = f.engine.getRun(f.run.id);
    expect(detail.run.state).toBe('failed');
    expect(f.queue.listMessages(f.run.id).items).toEqual([]);
    expect(detail.events.some((event) => event.type === 'data.routed')).toBe(false);
    expect(detail.turns[0]?.outputs).toEqual({});
  });

  it('keeps streamed output informational until the final result is fully validated', async () => {
    const fixture = persistentFixture();
    fixture.adapter.metadata.capabilities.streaming = true;
    const final = deferred<void>();
    const started = deferred<void>();
    fixture.adapter.executeStream = async function* () {
      yield { type: 'text_delta', text: 'Proposed answer, not committed.' };
      started.resolve();
      await final.promise;
      yield {
        type: 'result',
        result: { outputs: { answer: 42 }, completion: 'completed' } as unknown as RuntimeResult,
      };
    };
    const f = setup(fixture.adapter);
    const tick = f.engine.tick();
    await started.promise;
    const detail = f.engine.getRun(f.run.id);
    expect(detail.events.filter((event) => event.type === 'runtime.stream')).toHaveLength(1);
    expect(f.queue.listMessages(f.run.id).items).toEqual([]);
    expect(detail.turns[0]?.state).toBe('running');
    final.resolve();
    await tick;
    expect(f.engine.getRun(f.run.id).run.state).toBe('failed');
    expect(f.queue.listMessages(f.run.id).items).toEqual([]);
  });

  it('persists usage and final diagnostics with the authoritative provider identifier', async () => {
    const fixture = persistentFixture();
    fixture.adapter.metadata.capabilities.usage = true;
    const usage = {
      inputTokens: { status: 'actual' as const, value: 12 },
      outputTokens: { status: 'estimated' as const, value: 8 },
      costUsd: { status: 'unavailable' as const, value: null },
    };
    const diagnostics = [
      { code: 'fixture.warning', severity: 'warning' as const, message: 'Controlled diagnostic' },
    ];
    fixture.adapter.getUsage = async () => usage;
    fixture.adapter.execute = async () => ({
      ...empty(),
      summary: 'Validated fixture result',
      diagnostics,
    });
    const f = setup(fixture.adapter);
    await f.engine.tick();
    const detail = f.engine.getRun(f.run.id);
    expect(f.runtime.list('usage_record', { runId: f.run.id }).items[0]).toMatchObject(usage);
    expect(detail.events.find((event) => event.type === 'runtime.result')?.payload).toMatchObject({
      usage,
      diagnostics,
      providerSessionId: fixture.calls.created[0],
    });
    expect(detail.sessions[0]?.providerSession?.externalId).toBe(fixture.calls.created[0]);
  });

  it('bounds session creation and fences a late provider response from binding or executing', async () => {
    vi.useFakeTimers();
    const fixture = persistentFixture();
    const created = deferred<RuntimeManagedSession>();
    const started = deferred<Parameters<RuntimeAdapter['createSession']>[0]>();
    fixture.adapter.createSession = (context) => {
      started.resolve(context);
      return created.promise;
    };
    const f = setup(fixture.adapter, { maxDurationMs: 10 });
    const tick = f.engine.tick();
    const context = await started.promise;
    await vi.advanceTimersByTimeAsync(11);
    await tick;
    expect(context.signal.aborted).toBe(true);
    expect(f.engine.getRun(f.run.id).run.state).toBe('failed');
    created.resolve({
      runId: context.runId,
      sessionId: context.sessionId,
      runtimeId: fixture.adapter.id,
      adapterVersion: fixture.adapter.version,
      externalId: 'late-orphan',
      status: 'active',
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(f.provider.get(context.sessionId)).toBeUndefined();
    expect(fixture.calls.turns).toEqual([]);
    expect(
      f.engine.getRun(f.run.id).events.some((event) => event.type === 'runtime.session_created'),
    ).toBe(false);
  });

  it('calls adapter cancellation and rejects late streamed events after user cancellation', async () => {
    const fixture = persistentFixture();
    fixture.adapter.metadata.capabilities.streaming = true;
    fixture.adapter.metadata.capabilities.cancellation = true;
    const cancelled = vi.fn(async () => undefined);
    fixture.adapter.cancel = cancelled;
    const started = deferred<void>();
    const finish = deferred<void>();
    fixture.adapter.executeStream = async function* () {
      started.resolve();
      await finish.promise;
      yield { type: 'text_delta', text: 'late' };
      yield { type: 'result', result: empty() };
    };
    const f = setup(fixture.adapter);
    const tick = f.engine.tick();
    await started.promise;
    f.engine.cancel(f.run.id);
    await tick;
    finish.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(f.engine.getRun(f.run.id).run.state).toBe('cancelled');
    expect(
      f.engine.getRun(f.run.id).events.filter((event) => event.type === 'runtime.stream'),
    ).toEqual([]);
  });
  it('keeps cancellation fenced when a native cancel method throws synchronously', async () => {
    const fixture = persistentFixture();
    fixture.adapter.metadata.capabilities.cancellation = true;
    fixture.adapter.cancel = () => {
      throw new Error('Provider cancellation failed');
    };
    const started = deferred<void>();
    const finish = deferred<void>();
    fixture.adapter.execute = async () => {
      started.resolve();
      await finish.promise;
      return empty();
    };
    const f = setup(fixture.adapter);
    const tick = f.engine.tick();
    await started.promise;
    f.engine.cancel(f.run.id);
    await tick;
    finish.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(f.engine.getRun(f.run.id).run.state).toBe('cancelled');
    expect(f.engine.getRun(f.run.id).run.outputs).toEqual({});
  });
});
