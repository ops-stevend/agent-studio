import { describe, expect, it } from 'vitest';
import { DraftAgentDefinitionSchema, PublishedAgentDefinitionSchema } from '../src/definitions.js';
import { deserializeEntity, serializeEntity } from '../src/serialization.js';
import { makeAgent } from './fixtures.js';

describe('agent builder definition additions', () => {
  it('loads historical published definitions with stable defaults', () => {
    const old = { ...makeAgent() };
    const { roleDescription: _role, lifecycle: _lifecycle, ...historical } = old;
    expect(_role).toBe('');
    expect(_lifecycle.retry.maxAttempts).toBe(1);
    const parsed = PublishedAgentDefinitionSchema.parse(historical);
    expect(parsed.roleDescription).toBe('');
    expect(parsed.lifecycle.retry).toEqual({
      maxAttempts: 1,
      initialDelayMs: 1000,
      maxDelayMs: 30000,
      backoff: 'fixed',
    });
    expect(
      deserializeEntity('agent_definition', serializeEntity('agent_definition', parsed)),
    ).toEqual(parsed);
  });

  it('stores arbitrary responsibility descriptions without fixed roles', () => {
    for (const roleDescription of ['Engineering', 'Research', 'Email', 'QA', 'Gardening']) {
      const value = { ...makeAgent(), roleDescription };
      expect(PublishedAgentDefinitionSchema.parse(value).roleDescription).toBe(roleDescription);
    }
  });

  it('bounds total attempts and delay relationships', () => {
    for (const retry of [
      { maxAttempts: 0 },
      { maxAttempts: 11 },
      { initialDelayMs: 100, maxDelayMs: 50 },
    ])
      expect(
        PublishedAgentDefinitionSchema.safeParse({ ...makeAgent(), lifecycle: { retry } }).success,
      ).toBe(false);
    expect(
      PublishedAgentDefinitionSchema.parse({
        ...makeAgent(),
        lifecycle: { retry: { maxAttempts: 10, backoff: 'exponential' } },
      }).lifecycle.retry.maxAttempts,
    ).toBe(10);
  });

  it('rejects nested runtime credentials while permitting token/password data contracts', () => {
    for (const key of [
      'apiKey',
      'api_key',
      'accessToken',
      'password',
      'authorization',
      'privateKey',
    ])
      expect(
        PublishedAgentDefinitionSchema.safeParse({
          ...makeAgent(),
          runtime: { runtimeId: 'custom', config: { nested: [{ [key]: 'test-only-secret' }] } },
        }).success,
      ).toBe(false);
    const { publishedAt: _publishedAt, ...base } = makeAgent();
    expect(_publishedAt).toBeDefined();
    const draft = DraftAgentDefinitionSchema.parse({
      ...base,
      state: 'draft',
      versionId: null,
      inputPorts: [
        {
          id: 'credentials-contract',
          name: 'Credential data structure',
          direction: 'input',
          schema: {
            type: 'object',
            properties: { token: { type: 'string' }, password: { type: 'string' } },
          },
        },
      ],
    });
    expect(draft.inputPorts[0]?.schema).toHaveProperty('properties.token');
  });
});
