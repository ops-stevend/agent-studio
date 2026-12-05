import { describe, expect, it } from 'vitest';
import {
  PublishedAgentDefinitionSchema,
  RuntimeExecutionError,
  RuntimeExecutionEventSchema,
  type RuntimeAdapter,
  type RuntimeInvocation,
  type RuntimeLifecycleContext,
  type RuntimeManagedSession,
} from '@swarm-studio/domain';
import { DeterministicDemoRuntime, createDefaultRuntimeRegistry } from '../src/adapters.js';
import { assertRuntimeSession, RuntimeRegistry } from '../src/registry.js';
import { createDefaultRuntimeCatalog } from '../src/metadata.js';

function context(
  runtimeId: string,
  signal = new AbortController().signal,
): RuntimeLifecycleContext {
  return {
    runId: 'run',
    sessionId: 'session',
    signal,
    agent: PublishedAgentDefinitionSchema.parse({
      id: 'agent',
      state: 'published',
      versionId: 'v1',
      publishedAt: '2026-12-04T00:00:00Z',
      name: 'Contract fixture',
      systemInstructions: 'Test.',
      runtime: { runtimeId, config: {} },
      metadata: { createdAt: '2026-12-04T00:00:00Z', updatedAt: '2026-12-04T00:00:00Z' },
    }),
  };
}
function invocation(
  ctx: RuntimeLifecycleContext,
  session: RuntimeManagedSession,
): RuntimeInvocation {
  return {
    ...ctx,
    managedSession: session,
    turnId: 'turn',
    correlationId: 'correlation',
    inputs: {},
    messages: [],
    currentTask: null,
    inbox: [],
    attempt: 1,
    turnIndex: 1,
    allowedTools: [],
    destinations: [],
    workspace: null,
    limits: ctx.agent.limits,
  };
}

/** Controlled provider fixture: persistent session data exists only in this test. */
function persistentFixture(): RuntimeAdapter {
  const sessions = new Map<string, RuntimeManagedSession>();
  let sequence = 0;
  const demo = new DeterministicDemoRuntime();
  const adapter: RuntimeAdapter = {
    id: 'persistent-fixture',
    version: '1.0.0',
    kind: 'test_demo',
    replaySafety: 'safe',
    metadata: {
      ...demo.metadata,
      id: 'persistent-fixture',
      capabilities: { ...demo.metadata.capabilities, persistentSessions: true },
    },
    validateConfiguration: () => ({ valid: true, diagnostics: [] }),
    checkAvailability: async () => ({ available: true, diagnostics: [] }),
    checkAuthentication: async () => ({ status: 'not_required', diagnostics: [] }),
    async createSession(ctx) {
      if (ctx.signal.aborted)
        throw new RuntimeExecutionError('Fixture aborted.', {
          code: 'fixture.cancelled',
          retryable: false,
          outcome: 'known',
        });
      const session: RuntimeManagedSession = {
        runId: ctx.runId,
        sessionId: ctx.sessionId,
        runtimeId: adapter.id,
        adapterVersion: adapter.version,
        externalId: `provider-${++sequence}`,
        status: 'active',
      };
      sessions.set(session.externalId, session);
      return { ...session };
    },
    async resumeSession(ctx, session) {
      assertRuntimeSession(adapter, ctx, session);
      if (ctx.signal.aborted)
        throw new RuntimeExecutionError('Fixture aborted.', {
          code: 'fixture.cancelled',
          retryable: false,
          outcome: 'known',
        });
      const stored = sessions.get(session.externalId);
      if (!stored || stored.status !== 'active')
        throw new RuntimeExecutionError('Fixture provider session expired.', {
          code: 'fixture.session_expired',
          retryable: false,
          outcome: 'known',
        });
      return { ...stored };
    },
    async execute(input) {
      await adapter.resumeSession?.(input, input.managedSession);
      return { outputs: { continued: input.managedSession.externalId }, completion: 'completed' };
    },
    async *executeStream(input) {
      yield { type: 'result', result: await adapter.execute(input) };
    },
    async cancel(ctx, session) {
      assertRuntimeSession(adapter, ctx, session);
    },
    async disposeSession(ctx, session) {
      assertRuntimeSession(adapter, ctx, session);
      sessions.delete(session.externalId);
    },
  };
  return adapter;
}

for (const [name, factory] of [
  ['demo', () => new DeterministicDemoRuntime()],
  ['controlled persistent fixture', persistentFixture],
] as const) {
  describe(`shared adapter lifecycle contract: ${name}`, () => {
    it('registers, validates configuration, checks availability and authentication, creates isolated sessions, executes and disposes', async () => {
      const adapter: RuntimeAdapter = factory();
      const registry = new RuntimeRegistry([adapter]);
      const ctx = context(adapter.id);
      expect(registry.get(adapter.id)).toBe(adapter);
      expect(registry.validateConfiguration(adapter.id, ctx.agent.runtime).valid).toBe(true);
      expect(await adapter.checkAvailability(ctx)).toEqual({ available: true, diagnostics: [] });
      expect(await adapter.checkAuthentication(ctx)).toEqual({
        status: 'not_required',
        diagnostics: [],
      });
      const first = await adapter.createSession(ctx);
      const second = await adapter.createSession(ctx);
      expect(first.externalId).not.toBe(second.externalId);
      expect(first).toMatchObject({
        runId: ctx.runId,
        sessionId: ctx.sessionId,
        runtimeId: adapter.id,
        adapterVersion: adapter.version,
        status: 'active',
      });
      expect((await adapter.execute(invocation(ctx, first))).completion).toBe('completed');
      if (adapter.metadata.capabilities.persistentSessions)
        expect(await adapter.resumeSession?.(ctx, first)).toEqual(first);
      else expect(adapter.resumeSession).toBeUndefined();
      await adapter.disposeSession(ctx, first);
      await adapter.disposeSession(ctx, second);
    });

    it('rejects pre-aborted creation and mismatched ownership without resetting a session', async () => {
      const adapter: RuntimeAdapter = factory();
      const ctx = context(adapter.id);
      const session = await adapter.createSession(ctx);
      for (const changed of [
        { runId: 'other-run' },
        { sessionId: 'other-session' },
        { runtimeId: 'other-runtime' },
        { adapterVersion: 'other-version' },
        { status: 'expired' as const },
      ]) {
        const invalid = { ...session, ...changed };
        await expect(adapter.execute(invocation(ctx, invalid))).rejects.toMatchObject({
          category: 'session_invalid',
        });
        await expect(adapter.disposeSession(ctx, invalid)).rejects.toMatchObject({
          category: 'session_invalid',
        });
      }
      const controller = new AbortController();
      controller.abort();
      await expect(
        adapter.createSession(context(adapter.id, controller.signal)),
      ).rejects.toMatchObject({ category: 'cancelled' });
      if (adapter.resumeSession)
        await expect(
          adapter.resumeSession(context(adapter.id, controller.signal), session),
        ).rejects.toMatchObject({ category: 'cancelled' });
      await adapter.disposeSession(ctx, session);
      if (adapter.resumeSession)
        await expect(adapter.resumeSession(ctx, session)).rejects.toMatchObject({
          category: 'session_invalid',
        });
    });

    it('streams schema-valid informational events and a final result through the same contract', async () => {
      const adapter: RuntimeAdapter = factory();
      const ctx = context(adapter.id);
      const session = await adapter.createSession(ctx);
      const events = [];
      for await (const event of adapter.executeStream?.(invocation(ctx, session)) ?? []) {
        expect(RuntimeExecutionEventSchema.safeParse(event).success).toBe(true);
        events.push(event);
      }
      expect(events.filter((event) => event.type === 'result')).toHaveLength(1);
      expect(
        RuntimeExecutionEventSchema.safeParse({ type: 'action', action: { type: 'complete_task' } })
          .success,
      ).toBe(false);
      await adapter.disposeSession(ctx, session);
    });
  });
}

describe('runtime registry and explicit capability surface', () => {
  it('catalogs actual registered adapters and retains an unavailable custom profile', () => {
    expect(createDefaultRuntimeRegistry().catalog()).toEqual(createDefaultRuntimeCatalog());
    expect(new RuntimeRegistry().catalog()).toHaveLength(1);
    expect(new RuntimeRegistry().catalog()[0]).toMatchObject({
      id: 'custom',
      executionAvailable: false,
    });
  });
  it('publishes adapter-owned reasoning configuration contracts without server overrides', () => {
    const adapter = persistentFixture();
    const reasoning = {
      type: 'object',
      properties: { effort: { enum: ['low', 'high'] } },
      required: ['effort'],
      additionalProperties: false,
    };
    adapter.metadata.reasoningSchema = reasoning;
    adapter.metadata.configurationSchema = {
      type: 'object',
      properties: { reasoning },
      additionalProperties: false,
    };
    const registry = new RuntimeRegistry([adapter]);
    expect(registry.catalog().find((item) => item.id === adapter.id)?.reasoningSchema).toEqual(
      reasoning,
    );
    expect(
      registry.validateConfiguration(adapter.id, {
        runtimeId: adapter.id,
        config: { reasoning: { effort: 'low' } },
      }).valid,
    ).toBe(true);
    expect(
      registry.validateConfiguration(adapter.id, {
        runtimeId: adapter.id,
        config: { reasoning: { effort: 'unknown' } },
      }).valid,
    ).toBe(false);
  });

  it('pins a cloned metadata declaration and identity across registrations', () => {
    const adapter = new DeterministicDemoRuntime();
    const original = adapter.metadata;
    const registry = new RuntimeRegistry([adapter]);
    expect(adapter.metadata).not.toBe(original);
    expect(Object.isFrozen(adapter.metadata.capabilities)).toBe(true);
    expect(Object.isFrozen(adapter.metadata.configurationSchema)).toBe(true);
    expect(() => {
      adapter.metadata.capabilities.persistentSessions = true;
    }).toThrow();
    expect(() => {
      Object.assign(adapter, { version: 'changed' });
    }).toThrow();
    expect(() => {
      Object.assign(adapter, { metadata: original });
    }).toThrow();
    expect(new RuntimeRegistry([adapter]).get(adapter.id)).toBe(adapter);
    expect(registry.catalog()[1]?.adapterVersion).toBe('1.0.0');
    expect(registry.catalog()[1]?.capabilities?.persistentSessions).toBe(false);
  });

  it('pins registered methods including absent optional methods while allowing internal execution state', async () => {
    class MutableDemo extends DeterministicDemoRuntime {}
    const adapter = new MutableDemo();
    const registry = new RuntimeRegistry([adapter]);
    const methods = [
      'validateConfiguration',
      'checkAvailability',
      'checkAuthentication',
      'createSession',
      'disposeSession',
      'execute',
      'resumeSession',
      'executeStream',
      'cancel',
      'getUsage',
    ] as const;
    for (const method of methods) {
      const descriptor = Object.getOwnPropertyDescriptor(adapter, method);
      expect(descriptor).toMatchObject({ writable: false, configurable: false });
      expect(() => Object.assign(adapter, { [method]: () => undefined })).toThrow();
      expect(Reflect.deleteProperty(adapter, method)).toBe(false);
    }
    const originalExecute = adapter.execute;
    MutableDemo.prototype.execute = async () => ({
      outputs: { changed: true },
      completion: 'completed',
    });
    expect(adapter.execute).toBe(originalExecute);
    expect(Object.getOwnPropertyDescriptor(adapter, 'resumeSession')?.value).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(adapter, 'getUsage')?.value).toBeUndefined();
    expect(new RuntimeRegistry([adapter]).get(adapter.id)).toBe(adapter);
    const ctx = context(adapter.id);
    ctx.agent.runtime.config = { delayMs: 1000 };
    const session = await adapter.createSession(ctx);
    const pending = registry.get(adapter.id)!.execute(invocation(ctx, session));
    const cancelled = expect(pending).rejects.toMatchObject({ category: 'cancelled' });
    await adapter.cancel(ctx, session);
    await cancelled;
    await adapter.disposeSession(ctx, session);
  });

  it('rejects duplicate IDs, identity disagreement, invalid schemas and capability/method disagreement', () => {
    const registry = createDefaultRuntimeRegistry();
    expect(() => registry.register(new DeterministicDemoRuntime())).toThrow(/already/);
    function changed(values: object): RuntimeAdapter {
      const demo = new DeterministicDemoRuntime();
      return Object.assign(
        Object.create(Object.getPrototypeOf(demo)) as RuntimeAdapter,
        demo,
        values,
      );
    }
    const demo = new DeterministicDemoRuntime();
    expect(() => new RuntimeRegistry([changed({ version: 'different' })])).toThrow(/identity/);
    expect(
      () =>
        new RuntimeRegistry([
          changed({ metadata: { ...demo.metadata, configurationSchema: { type: 'invalid' } } }),
        ]),
    ).toThrow();
    for (const [capability, method] of [
      ['persistentSessions', 'resumeSession'],
      ['streaming', 'executeStream'],
      ['cancellation', 'cancel'],
      ['usage', 'getUsage'],
    ] as const) {
      expect(
        () =>
          new RuntimeRegistry([
            changed({
              metadata: {
                ...demo.metadata,
                capabilities: {
                  ...demo.metadata.capabilities,
                  [capability]: !demo.metadata.capabilities[capability],
                },
              },
            }),
          ]),
      ).toThrow(/capability/);
      if (capability === 'streaming' || capability === 'cancellation')
        expect(() => new RuntimeRegistry([changed({ [method]: undefined })])).toThrow(/capability/);
    }
    expect(() => new RuntimeRegistry([changed({ createSession: undefined })])).toThrow(/Missing/);
  });

  it('rejects configuration mismatches, credentials and unsupported model/workspace explicitly', () => {
    const registry = createDefaultRuntimeRegistry();
    const ctx = context('demo');
    for (const config of [
      { ...ctx.agent.runtime, config: { delayMs: 1001 } },
      { ...ctx.agent.runtime, runtimeId: 'other' },
      { ...ctx.agent.runtime, credentialRef: 'credential' },
      { ...ctx.agent.runtime, model: 'model' },
      { ...ctx.agent.runtime, workspaceId: 'workspace' },
      { ...ctx.agent.runtime, config: { apiKey: 'must-not-echo' } },
    ]) {
      const result = registry.validateConfiguration('demo', config);
      expect(result.valid).toBe(false);
      expect(JSON.stringify(result)).not.toContain('must-not-echo');
    }
    expect(registry.validateConfiguration('missing', ctx.agent.runtime).valid).toBe(false);
  });

  it('cancels an in-flight demo execution through its advertised adapter cancellation method', async () => {
    const adapter = new DeterministicDemoRuntime();
    const ctx = context(adapter.id);
    ctx.agent.runtime.config = { delayMs: 1000 };
    const session = await adapter.createSession(ctx);
    const pending = adapter.execute(invocation(ctx, session));
    const rejected = expect(pending).rejects.toMatchObject({
      category: 'cancelled',
      outcome: 'known',
    });
    await adapter.cancel(ctx, session);
    await rejected;
    await adapter.disposeSession(ctx, session);
  });
});
