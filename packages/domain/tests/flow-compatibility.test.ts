import { describe, expect, it } from 'vitest';
import {
  compareSchemas,
  mappedSchemaCompatibility,
  analyzeDataCycles,
} from '../src/flow-compatibility.js';
import { DataConnectionSchema } from '../src/definitions.js';
import { makeSwarm } from './fixtures.js';

describe('conservative schema compatibility', () => {
  it('supports primitive type sets and integer widening', () => {
    expect(compareSchemas({ type: 'integer' }, { type: 'number' }).status).toBe('compatible');
    expect(compareSchemas({ type: 'number' }, { type: 'integer' }).status).toBe('incompatible');
    expect(compareSchemas({ type: ['string', 'number'] }, { type: 'string' }).status).toBe(
      'incompatible',
    );
    expect(compareSchemas({ type: 'string' }, { type: ['string', 'null'] }).status).toBe(
      'compatible',
    );
  });
  it('handles Boolean schemas and unconstrained object schemas', () => {
    expect(compareSchemas(false, { type: 'number' }).status).toBe('compatible');
    expect(compareSchemas(true, {}).status).toBe('compatible');
    expect(compareSchemas(true, { type: 'number' }).status).toBe('incompatible');
    expect(compareSchemas({ type: 'number' }, false).status).toBe('incompatible');
  });
  it('checks finite source values exactly without echoing values', () => {
    expect(compareSchemas({ enum: [1, 2] }, { type: 'number', minimum: 0 }).status).toBe(
      'compatible',
    );
    const rejected = compareSchemas({ enum: ['SECRET_TEST_VALUE', 2] }, { type: 'number' });
    expect(rejected.status).toBe('incompatible');
    expect(JSON.stringify(rejected)).not.toContain('SECRET_TEST_VALUE');
    expect(
      compareSchemas({ const: { answer: 1 } }, { type: 'object', required: ['answer'] }).status,
    ).toBe('compatible');
  });
  it('returns unknown for unsupported constraints and complex composition', () => {
    expect(
      compareSchemas({ type: 'string', minLength: 2 }, { type: 'string', minLength: 1 }).status,
    ).toBe('unknown');
    expect(compareSchemas({ allOf: [{ type: 'string' }] }, { type: 'string' }).status).toBe(
      'unknown',
    );
    expect(compareSchemas({ type: 'string' }, { enum: ['a'] }).status).toBe('unknown');
    const same = { type: 'string', pattern: '^a+$' };
    expect(compareSchemas(same, same).status).toBe('compatible');
  });
  it('checks homogeneous arrays without claiming array-index presence', () => {
    expect(
      compareSchemas(
        { type: 'array', items: { type: 'integer' } },
        { type: 'array', items: { type: 'number' } },
      ).status,
    ).toBe('compatible');
    expect(
      compareSchemas(
        { type: 'array', items: { type: 'string' } },
        { type: 'array', items: { type: 'number' } },
      ).status,
    ).toBe('incompatible');
    expect(
      mappedSchemaCompatibility(
        { type: 'array', items: { type: 'string' } },
        { type: 'string' },
        { kind: 'select', path: '/0' },
      ).status,
    ).toBe('unknown');
  });
  it('checks object requirements, properties and additional properties', () => {
    const source = {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      additionalProperties: false,
    };
    expect(
      compareSchemas(source, { type: 'object', properties: { name: { type: 'string' } } }).status,
    ).toBe('compatible');
    expect(compareSchemas({ ...source, required: [] }, { ...source }).status).toBe('incompatible');
    expect(compareSchemas({ ...source, additionalProperties: true }, source).status).toBe(
      'incompatible',
    );
    expect(
      compareSchemas(source, { ...source, properties: { name: { type: 'number' } } }).status,
    ).toBe('incompatible');
  });
  it('infers explicit required field selections, escaped pointers and object mapping literals', () => {
    const source = {
      type: 'object',
      properties: { 'a/b': { type: 'integer' } },
      required: ['a/b'],
      additionalProperties: false,
    };
    expect(
      mappedSchemaCompatibility(source, { type: 'number' }, { kind: 'select', path: '/a~1b' })
        .status,
    ).toBe('compatible');
    expect(
      mappedSchemaCompatibility(
        { ...source, required: [] },
        { type: 'number' },
        { kind: 'select', path: '/a~1b' },
      ).status,
    ).toBe('unknown');
    expect(
      mappedSchemaCompatibility(
        source,
        {
          type: 'object',
          properties: { count: { type: 'number' }, tag: { const: 'fixed' } },
          required: ['count', 'tag'],
          additionalProperties: false,
        },
        {
          kind: 'object',
          fields: {
            count: { kind: 'select', path: '/a~1b' },
            tag: { kind: 'literal', value: 'fixed' },
          },
        },
      ).status,
    ).toBe('compatible');
  });
  it('bounds and validates raw schemas/mappings before recursion', () => {
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(compareSchemas(cyclic, true)).toEqual({
      status: 'unknown',
      reasonCode: 'schema.invalid',
    });
    expect(mappedSchemaCompatibility({}, {}, { kind: 'select', path: '/bad~x' }).reasonCode).toBe(
      'mapping.invalid',
    );
    expect(compareSchemas({ $ref: 'https://example.test/schema' }, {}).reasonCode).toBe(
      'schema.invalid',
    );
  });
});

describe('enabled data cycle analysis', () => {
  it('allows cycles with schema-default finite bounds and marks all intra-component edges', () => {
    const swarm = makeSwarm();
    swarm.agentNodes.push({ ...swarm.agentNodes[0]!, id: 'second' });
    swarm.dataConnections = [
      ['forward', 'worker', 'second'],
      ['back', 'second', 'worker'],
    ].map(([id, source, target]) =>
      DataConnectionSchema.parse({
        id,
        source: { nodeId: source, portId: 'result' },
        target: { nodeId: target, portId: 'objective' },
      }),
    );
    expect(analyzeDataCycles(swarm)).toEqual({
      components: [['second', 'worker']],
      feedbackEdgeIds: ['back', 'forward'],
    });
    expect(swarm.executionPolicy.maxNodeActivations).toBe(100);
    expect(swarm.executionPolicy.limits.maxDurationMs).toBe(600000);
  });
  it('ignores disabled edges and handles self loops and invalid JSON safely', () => {
    const swarm = makeSwarm();
    swarm.dataConnections.push(
      DataConnectionSchema.parse({
        id: 'self',
        source: { nodeId: 'worker', portId: 'result' },
        target: { nodeId: 'worker', portId: 'objective' },
      }),
    );
    expect(analyzeDataCycles(swarm).feedbackEdgeIds).toEqual(['self']);
    swarm.dataConnections[0]!.enabled = false;
    expect(analyzeDataCycles(swarm).components).toEqual([]);
    expect(analyzeDataCycles({ executionPolicy: { maxNodeActivations: null } }).components).toEqual(
      [],
    );
  });
  it('preserves historical connections with static validation defaults', () => {
    expect(
      DataConnectionSchema.parse({
        id: 'edge',
        source: { nodeId: 'a', portId: 'out' },
        target: { nodeId: 'b', portId: 'in' },
      }).validationMode,
    ).toBe('static');
  });
});
