import { describe, expect, it } from 'vitest';

import { checkJsonBounds, validateJsonSchema, validatePayload } from '../src/schema-contracts.js';

describe('user-defined JSON Schema contracts', () => {
  it('validates original own prototype-named payload fields without normalizing them away', () => {
    const payload: unknown = JSON.parse('{"__proto__":"retained","constructor":"own"}');
    expect(
      validatePayload({ type: 'object', additionalProperties: false }, payload),
    ).toContainEqual(expect.objectContaining({ code: 'payload.invalid' }));
    expect(JSON.stringify(payload)).toBe('{"__proto__":"retained","constructor":"own"}');
    const schema: unknown = JSON.parse(
      '{"type":"object","properties":{"constructor":{"type":"string"}},"required":["__proto__","constructor"],"additionalProperties":{"type":"string"}}',
    );
    expect(validatePayload(schema, payload)).toEqual([]);
    expect(
      validatePayload(schema, JSON.parse('{"__proto__":1,"constructor":"own"}')),
    ).toContainEqual(expect.objectContaining({ code: 'payload.invalid', path: '/__proto__' }));
  });

  it('requires own fields instead of inherited Object prototype members', () => {
    for (const key of ['constructor', '__proto__', 'toString']) {
      expect(validatePayload({ type: 'object', required: [key] }, {})).toContainEqual(
        expect.objectContaining({ code: 'payload.invalid' }),
      );
      const payload = Object.create(null) as Record<string, unknown>;
      payload[key] = 'own';
      expect(validatePayload({ type: 'object', required: [key] }, payload)).toEqual([]);
    }
  });

  it('explicitly rejects prototype-named schema declarations the compiler cannot preserve', () => {
    const schema: unknown = JSON.parse(
      '{"type":"object","properties":{"__proto__":{"$ref":"https://example.test/remote"}}}',
    );
    expect(validateJsonSchema(schema)).toContainEqual(
      expect.objectContaining({ code: 'schema.unsupported_property' }),
    );
  });
  it('validates structured custom data without coercing or injecting defaults', () => {
    const schema = {
      type: 'object',
      properties: { count: { type: 'integer' }, label: { type: 'string', default: 'example' } },
      required: ['count'],
      additionalProperties: false,
    };
    const payload = { count: 3 };
    expect(validatePayload(schema, payload)).toEqual([]);
    expect(payload).toEqual({ count: 3 });
    expect(validatePayload(schema, { count: '3' })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'payload.invalid', path: '/count' }),
      ]),
    );
    expect(validatePayload(schema, { count: 3, extra: true })).not.toEqual([]);
  });

  it('supports document-local refs, arrays, formats, and Boolean contracts', () => {
    expect(
      validatePayload(
        {
          $defs: { email: { type: 'string', format: 'email' } },
          type: 'array',
          items: { $ref: '#/$defs/email' },
        },
        ['user@example.com'],
      ),
    ).toEqual([]);
    expect(validatePayload({ type: 'string', format: 'email' }, 'invalid')).not.toEqual([]);
    expect(validatePayload(true, null)).toEqual([]);
    expect(validatePayload(false, null)).not.toEqual([]);
  });

  it('rejects invalid schemas, unsupported dialects, and external schema loading', () => {
    expect(validateJsonSchema({ type: 'not-a-type' })).not.toEqual([]);
    expect(validateJsonSchema({ $schema: 'http://json-schema.org/draft-07/schema#' })).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'schema.dialect' })]),
    );
    expect(
      validateJsonSchema({ properties: { value: { $ref: 'https://example.com/remote.json' } } }),
    ).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'schema.external_ref' })]));
    expect(validateJsonSchema({ $ref: '#/$defs/missing' })).not.toEqual([]);
    expect(
      validateJsonSchema({ type: 'object', examples: [{ $ref: 'ordinary example data' }] }),
    ).toEqual([]);
  });

  it('rejects asynchronous validators instead of treating a Promise as valid output', () => {
    expect(validatePayload({ $async: true, type: 'string' }, 42)).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'schema.async' })]),
    );
    expect(validateJsonSchema({ properties: { value: { $async: true, type: 'number' } } })).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'schema.async' })]),
    );
  });

  it('rejects binary objects, nonfinite values, cycles, deep structures, and oversize payloads', () => {
    expect(checkJsonBounds(new Uint8Array([1, 2]))).not.toEqual([]);
    expect(checkJsonBounds(new Array(20_001))).not.toEqual([]);
    expect(checkJsonBounds(new Array(2))).not.toEqual([]);
    expect(checkJsonBounds(Object.assign([1], { extra: true }))).not.toEqual([]);
    expect(checkJsonBounds(Number.NaN)).not.toEqual([]);
    expect(checkJsonBounds({ value: undefined })).not.toEqual([]);
    const circular: { value?: unknown } = {};
    circular.value = circular;
    expect(checkJsonBounds(circular)).not.toEqual([]);
    let deep: unknown = {};
    for (let index = 0; index < 70; index++) deep = { deep };
    expect(checkJsonBounds(deep)).not.toEqual([]);
    expect(checkJsonBounds('é'.repeat(100), 150)).not.toEqual([]);
    expect(validatePayload(true, 'x'.repeat(1_048_576))).not.toEqual([]);
  });

  it('never executes getters or custom serialization during JSON bounds checks', () => {
    let calls = 0;
    const accessor = Object.defineProperty({}, 'value', {
      enumerable: true,
      get() {
        calls++;
        return 'unsafe';
      },
    });
    const serializer = Object.defineProperty({}, 'toJSON', {
      value() {
        calls++;
        return 'unsafe';
      },
    });
    const customArray: unknown = Object.setPrototypeOf([], {
      toJSON() {
        calls++;
        return 'unsafe';
      },
    });
    expect(checkJsonBounds(accessor)).not.toEqual([]);
    expect(checkJsonBounds(serializer)).not.toEqual([]);
    expect(checkJsonBounds(customArray)).not.toEqual([]);
    expect(calls).toBe(0);
  });
});
