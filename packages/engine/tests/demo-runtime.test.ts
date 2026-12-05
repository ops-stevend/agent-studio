import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PublishedAgentDefinitionSchema,
  ExecutionLimitsSchema,
  type RuntimeInvocation,
  type JsonObject,
} from '@swarm-studio/domain';
import { DeterministicDemoRuntime } from '../src/demo-runtime.js';

const runtime = new DeterministicDemoRuntime();
function invocation(
  config: JsonObject = {},
  options: Partial<RuntimeInvocation> = {},
): RuntimeInvocation {
  return {
    runId: 'run',
    sessionId: 'session',
    turnId: 'turn',
    correlationId: 'correlation',
    inputs: {},
    messages: [],
    currentTask: null,
    inbox: [],
    limits: ExecutionLimitsSchema.parse({}),
    allowedTools: [],
    destinations: [],
    workspace: null,
    managedSession: {
      runId: 'run',
      sessionId: 'session',
      runtimeId: 'demo',
      adapterVersion: '1.0.0',
      externalId: 'demo-test-session',
      status: 'active',
    },
    attempt: 1,
    turnIndex: 1,
    signal: new AbortController().signal,
    agent: PublishedAgentDefinitionSchema.parse({
      id: 'agent',
      state: 'published',
      versionId: 'agent-v1',
      publishedAt: '2026-12-04T00:00:00Z',
      name: 'Simulated demo',
      systemInstructions: 'Test only.',
      runtime: { runtimeId: 'demo', config },
      metadata: { createdAt: '2026-12-04T00:00:00Z', updatedAt: '2026-12-04T00:00:00Z' },
    }),
    ...options,
  };
}
afterEach(() => vi.useRealTimers());

describe('deterministic simulated runtime', () => {
  it('emits validated structured collaboration actions without generated task identifiers', async () => {
    const config: JsonObject = {
      steps: [
        {
          actions: [
            {
              type: 'delegate_task',
              recipientNodeId: 'custom',
              objective: 'Write a report',
              requirements: [],
              acceptanceCriteria: ['Cited'],
            },
          ],
        },
        {
          actions: [
            {
              type: 'request_revision',
              findings: [{ severity: 'warning', description: 'Add sources' }],
            },
          ],
        },
      ],
    };
    const first = await runtime.execute(invocation(config));
    const second = await runtime.execute(invocation(config, { turnIndex: 2 }));
    expect(first.actions?.[0]).toMatchObject({ type: 'delegate_task', recipientNodeId: 'custom' });
    expect(second.actions?.[0]).toMatchObject({
      type: 'request_revision',
      findings: [{ artifactId: null }],
    });
    expect(second.actions?.[0]).not.toHaveProperty('taskId');
    await expect(
      runtime.execute(
        invocation({
          actions: [
            {
              type: 'send_message',
              recipientNodeId: 'custom',
              messageType: 'conversation',
              payload: 'x',
              sender: 'forged',
            },
          ],
        }),
      ),
    ).rejects.toMatchObject({ code: 'demo.configuration' });
  });
  it('returns configured outputs and proposed messages as isolated inert JSON', async () => {
    const config = JSON.parse(
      '{"outputs":{"result":{"__proto__":{"x":1},"literal":"${process.exit()}"}},"messages":[{"recipientNodeId":"target","type":"conversation","payload":{"value":2}}]}',
    ) as JsonObject;
    const input = invocation(config);
    const result = await runtime.execute(input);
    expect(runtime).toMatchObject({ id: 'demo', kind: 'test_demo', replaySafety: 'safe' });
    expect(result).toEqual({
      outputs: config.outputs,
      messages: config.messages,
      completion: 'completed',
    });
    expect(Object.hasOwn(result.outputs.result as object, '__proto__')).toBe(true);
    (result.outputs.result as JsonObject).literal = 'mutated';
    expect((await runtime.execute(input)).outputs).toEqual(config.outputs);
    expect(await runtime.execute(invocation())).toEqual({
      outputs: {},
      messages: [],
      completion: 'completed',
    });
  });

  it('selects durable turn steps, inherits base fields, repeats the last step and survives new executor instances', async () => {
    const config = {
      outputs: { value: 'base' },
      messages: [{ recipientNodeId: 'target', type: 'status_update', payload: 'base' }],
      steps: [
        { outputs: { value: 'first' } },
        { outputs: { value: 'last' }, completion: 'waiting_for_input', messages: [] },
      ],
    };
    expect((await runtime.execute(invocation(config))).outputs).toEqual({ value: 'first' });
    expect((await runtime.execute(invocation(config))).messages).toHaveLength(1);
    const last = await runtime.execute(invocation(config, { turnIndex: 2 }));
    expect(last).toEqual({
      outputs: { value: 'last' },
      messages: [],
      completion: 'waiting_for_input',
    });
    expect(
      await new DeterministicDemoRuntime().execute(invocation(config, { turnIndex: 100 })),
    ).toEqual(last);
  });

  it('uses stable attempt coordinates for bounded safe failures and explicit simulated uncertainty', async () => {
    const config = { failuresBeforeSuccess: 2, outputs: { result: true } };
    for (const attempt of [1, 2])
      await expect(runtime.execute(invocation(config, { attempt }))).rejects.toMatchObject({
        code: 'demo.safe_failure',
        retryable: true,
        outcome: 'known',
        message: expect.stringContaining('Simulated'),
      });
    expect((await runtime.execute(invocation(config, { attempt: 3 }))).outputs).toEqual({
      result: true,
    });
    await expect(
      runtime.execute(invocation({ failuresBeforeSuccess: 1, failureOutcome: 'uncertain' })),
    ).rejects.toMatchObject({
      code: 'demo.uncertain_failure',
      retryable: false,
      outcome: 'uncertain',
    });
  });

  it('honors configured delay and aborts pending work promptly', async () => {
    vi.useFakeTimers();
    const delayed = runtime.execute(invocation({ delayMs: 1000 }));
    let completed = false;
    void delayed.then(() => {
      completed = true;
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(completed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await delayed;
    const controller = new AbortController();
    const cancelled = runtime.execute(invocation({ delayMs: 1000 }, { signal: controller.signal }));
    const assertion = expect(cancelled).rejects.toMatchObject({
      code: 'demo.cancelled',
      retryable: false,
      outcome: 'known',
    });
    controller.abort();
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
    await expect(
      runtime.execute(invocation({}, { signal: controller.signal })),
    ).rejects.toMatchObject({ code: 'demo.cancelled' });
  });

  it('rejects invalid configuration and invalid coordinates without reflecting configuration data', async () => {
    const input = invocation();
    input.agent.runtime.config = { delayMs: 1001, secretMarker: 'must-not-be-reflected' };
    await expect(runtime.execute(input)).rejects.toMatchObject({
      code: 'demo.configuration',
      outcome: 'known',
      retryable: false,
    });
    await expect(runtime.execute(input)).rejects.not.toThrow('must-not-be-reflected');
    for (const value of [0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(runtime.execute(invocation({}, { turnIndex: value }))).rejects.toMatchObject({
        code: 'demo.configuration',
      });
      await expect(runtime.execute(invocation({}, { attempt: value }))).rejects.toMatchObject({
        code: 'demo.configuration',
      });
    }
  });
});
