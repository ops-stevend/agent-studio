import { describe, expect, it } from 'vitest';
import {
  RuntimeCapabilitiesSchema,
  RuntimeManagedSessionSchema,
  RuntimeMetadataSchema,
  RuntimeUsageSchema,
} from '../src/runtime-metadata.js';
import {
  RuntimeExecutionEventSchema,
  validateRuntimeResult,
  validateRuntimeResultMetadata,
} from '../src/runtime-contracts.js';
import { AgentSessionSchema } from '../src/execution.js';
import { RuntimeExecutionError, classifyRuntimeFailureCode } from '../src/runtime-error.js';

const capabilities = {
  model: false,
  workspace: false,
  persistentSessions: false,
  streaming: false,
  cancellation: false,
  usage: false,
  structuredOutputs: true,
  toolExecution: [],
};
const unavailable = { status: 'unavailable', value: null };
const usage = { inputTokens: unavailable, outputTokens: unavailable, costUsd: unavailable };
const session = {
  runId: 'run',
  sessionId: 'session',
  runtimeId: 'demo',
  adapterVersion: '1',
  externalId: 'provider:opaque/id',
  status: 'active',
};

describe('provider independent runtime contracts', () => {
  it('requires explicit capabilities and unique supported tool mechanisms', () => {
    expect(RuntimeCapabilitiesSchema.safeParse(capabilities).success).toBe(true);
    expect(
      RuntimeCapabilitiesSchema.safeParse({ ...capabilities, streaming: undefined }).success,
    ).toBe(false);
    expect(
      RuntimeCapabilitiesSchema.safeParse({ ...capabilities, toolExecution: ['host', 'host'] })
        .success,
    ).toBe(false);
    expect(
      RuntimeCapabilitiesSchema.safeParse({ ...capabilities, toolExecution: ['shell'] }).success,
    ).toBe(false);
    expect(
      RuntimeMetadataSchema.safeParse({
        id: 'demo',
        version: '1',
        label: 'Demo',
        description: 'Simulated',
        kind: 'test_demo',
        replaySafety: 'safe',
        capabilities,
        configurationSchema: false,
      }).success,
    ).toBe(true);
  });

  it('bounds opaque provider mappings while requiring adapter ownership and version', () => {
    expect(RuntimeManagedSessionSchema.parse(session)).toEqual(session);
    expect(RuntimeManagedSessionSchema.safeParse({ ...session, adapterVersion: '' }).success).toBe(
      false,
    );
    expect(RuntimeManagedSessionSchema.safeParse({ ...session, runId: undefined }).success).toBe(
      false,
    );
    expect(
      RuntimeManagedSessionSchema.safeParse({ ...session, externalId: 'x'.repeat(2049) }).success,
    ).toBe(false);
    const legacy = AgentSessionSchema.parse({
      id: 'session',
      runId: 'run',
      nodeId: 'node',
      runtimeId: 'demo',
      agentVersion: { definitionId: 'agent', versionId: 'v1' },
      state: 'created',
      providerSession: { externalId: 'historical', status: 'expired' },
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    });
    expect(legacy.adapterVersion).toBe(null);
    expect(legacy.providerSession?.externalId).toBe('historical');
  });

  it('retains unavailable accounting instead of inventing zero', () => {
    expect(RuntimeUsageSchema.parse(usage)).toEqual(usage);
    for (const value of [-1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(
        RuntimeUsageSchema.safeParse({
          ...usage,
          inputTokens: { status: 'actual', value },
        }).success,
      ).toBe(false);
    }
    expect(
      RuntimeUsageSchema.safeParse({ ...usage, costUsd: { status: 'unavailable', value: 0 } })
        .success,
    ).toBe(false);
    expect(RuntimeUsageSchema.safeParse({ ...usage, providerRawResponse: {} }).success).toBe(false);
  });

  it('strictly validates normalized metadata and final action/output shapes', () => {
    const result = {
      outputs: { result: { value: 2 } },
      completion: 'completed',
      summary: 'Done',
      usage,
      providerSessionId: session.externalId,
      artifacts: [{ artifactId: 'artifact', mimeType: 'text/plain', checksum: 'a'.repeat(64) }],
      diagnostics: [{ code: 'runtime.info', severity: 'info', message: 'Completed' }],
    };
    expect(validateRuntimeResult(result)).toEqual(result);
    for (const patch of [
      { summary: 'x'.repeat(16_385) },
      { artifacts: [{ path: '/etc/passwd' }] },
      { diagnostics: [{ code: 'x', severity: 'info', message: 'safe', token: 'secret' }] },
      { providerSessionId: '' },
      { actions: [{ type: 'grant_permission' }] },
      { outputs: [] },
      { completion: 'success' },
      { unknown: true },
    ])
      expect(() => validateRuntimeResult({ ...result, ...patch })).toThrow();
    expect(() =>
      validateRuntimeResultMetadata({
        diagnostics: Array.from({ length: 129 }, () => ({
          code: 'x',
          severity: 'info',
          message: 'safe',
        })),
      }),
    ).toThrow();
    expect(() => validateRuntimeResultMetadata({ summary: '\u2022'.repeat(100_000) })).toThrow();
  });

  it('keeps streamed content informational and validates final stream results', () => {
    expect(
      RuntimeExecutionEventSchema.safeParse({ type: 'text_delta', text: 'Hello' }).success,
    ).toBe(true);
    expect(
      RuntimeExecutionEventSchema.safeParse({ type: 'send_message', recipientNodeId: 'other' })
        .success,
    ).toBe(false);
    expect(
      RuntimeExecutionEventSchema.safeParse({
        type: 'result',
        result: { outputs: {}, completion: 'completed', secret: 'x' },
      }).success,
    ).toBe(false);
  });

  it('separates failure classification, retryability and uncertain outcomes', () => {
    const pairs = {
      'runtime.authentication': 'authentication',
      'provider.timeout': 'timeout',
      'runtime.rate_limit': 'rate_limit',
      'runtime.malformed_output': 'malformed_output',
      'runtime.context_limit': 'context_limit',
      'runtime.cancelled': 'cancelled',
      'runtime.unsupported': 'unsupported',
      'runtime.session_expired': 'session_invalid',
      'provider.unavailable': 'provider',
    } as const;
    for (const [code, category] of Object.entries(pairs))
      expect(classifyRuntimeFailureCode(code)).toBe(category);
    const error = new RuntimeExecutionError('Request could not complete', {
      code: 'provider.rate_limit',
      retryable: true,
      outcome: 'uncertain',
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.category).toBe('rate_limit');
    expect(error.retryable).toBe(true);
    expect(error.outcome).toBe('uncertain');
    expect(
      new RuntimeExecutionError('Safe message', {
        code: 'provider.custom',
        category: 'session_invalid',
        retryable: false,
        outcome: 'known',
      }).category,
    ).toBe('session_invalid');
  });
});
