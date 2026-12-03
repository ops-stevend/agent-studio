import { describe, expect, it } from 'vitest';
import { JsonValueSchema, JsonObjectSchema } from '../src/common.js';
import { CanvasLayoutSchema, MappingSchema } from '../src/definitions.js';
import { parseEntity, serializeEntity, deserializeEntity } from '../src/serialization.js';
import { makeAgent, makeSwarm } from './fixtures.js';

describe('lossless bounded JSON contracts', () => {
  it('deeply clones own prototype-named keys without changing prototypes or input', () => {
    const original = JSON.parse(
      '{"__proto__":{"nested":{"constructor":"value"}},"items":[{"__proto__":1}]}',
    ) as Record<string, unknown>;
    const cloned = JsonObjectSchema.parse(original);
    expect(JSON.stringify(cloned)).toBe(JSON.stringify(original));
    expect(Object.hasOwn(cloned, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(cloned)).toBe(Object.prototype);
    expect(cloned.__proto__).not.toBe(original.__proto__);
    expect(Object.getPrototypeOf(original)).toBe(Object.prototype);
    expect(Object.hasOwn(Object.prototype, 'nested')).toBe(false);
  });
  it('rejects unsafe JSON before invoking accessors or traversing cycles', () => {
    let calls = 0;
    const getter = Object.defineProperty({}, 'value', {
      enumerable: true,
      get() {
        calls++;
        return 1;
      },
    });
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    const extraArray = Object.assign([1], { extra: true });
    for (const value of [
      getter,
      cyclic,
      new Array(2),
      extraArray,
      Object.create({ inherited: true }) as unknown,
      { bad: undefined },
      Number.POSITIVE_INFINITY,
    ])
      expect(JsonValueSchema.safeParse(value).success).toBe(false);
    expect(calls).toBe(0);
  });
  it('preserves nested schema examples, input defaults and runtime configuration through entities', () => {
    const data = JSON.parse('{"__proto__":{"constructor":"retained"}}') as Record<string, never>;
    const agent = makeAgent();
    const source = {
      ...agent,
      runtime: { ...agent.runtime, config: { custom: data } },
      inputPorts: [
        { ...agent.inputPorts[0]!, schema: { type: 'object', examples: [data] }, default: data },
      ],
    };
    const parsed = parseEntity('agent_definition', source);
    expect(JSON.stringify(parsed.runtime.config.custom)).toBe(JSON.stringify(data));
    expect(JSON.stringify(parsed.inputPorts[0]!.default)).toBe(JSON.stringify(data));
    expect(JSON.stringify(parsed.inputPorts[0]!.schema)).toContain('__proto__');
    expect(
      deserializeEntity('agent_definition', serializeEntity('agent_definition', source)),
    ).toEqual(parsed);
  });
  it('preserves mapping field names and literal values while validating dictionary keys', () => {
    const mapping = JSON.parse(
      '{"kind":"object","fields":{"__proto__":{"kind":"literal","value":{"__proto__":"kept"}},"constructor":{"kind":"literal","value":1}}}',
    ) as unknown;
    const parsed = MappingSchema.parse(mapping);
    expect(JSON.stringify(parsed)).toBe(JSON.stringify(mapping));
    const swarm = makeSwarm();
    swarm.controlNodes.push({
      id: 'transform',
      kind: 'transform',
      name: 'Map',
      inputPorts: [],
      outputPorts: [],
      mapping: parsed,
    });
    const roundTrip = deserializeEntity(
      'swarm_definition',
      serializeEntity('swarm_definition', swarm),
    );
    expect(JSON.stringify(roundTrip.controlNodes)).toContain('"__proto__"');
    expect(
      CanvasLayoutSchema.parse({ nodes: { constructor: { x: 1, y: 2 } } }).nodes.constructor,
    ).toEqual({ x: 1, y: 2 });
    expect(
      CanvasLayoutSchema.safeParse(JSON.parse('{"nodes":{"__proto__":{"x":1,"y":2}}}')).success,
    ).toBe(false);
  });
});
