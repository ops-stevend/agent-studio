import { describe, expect, it } from 'vitest';
import {
  selectJsonPointer,
  evaluateCondition,
  applyMapping,
  routePayload,
  projectConnectionPayload,
  createJoinState,
  acceptJoinInput,
  evaluateJoinTimeout,
  type OperatorResult,
  type JoinScope,
  type JoinState,
} from '../src/flow-operators.js';
function unwrap<T>(result: OperatorResult<T>): T {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}
const port = (
  id: string,
  direction: 'input' | 'output',
  schema: unknown = {},
  rest: Record<string, unknown> = {},
) => ({ id, name: id, direction, schema, ...rest });
const context: JoinScope = { runId: 'run', nodeId: 'join', correlationId: 'group' };
const join = (rest: Record<string, unknown> = {}) => ({
  id: 'join',
  kind: 'join',
  name: 'Collect',
  correlation: 'same_correlation',
  timeoutMs: 100,
  onTimeout: 'fail',
  inputPorts: [
    port('left', 'input', { type: ['string', 'null'] }),
    port('right', 'input', { type: 'number' }),
    port('optional', 'input', { type: 'boolean' }, { required: false }),
  ],
  outputPorts: [],
  ...rest,
});
const deliver = (portId: string, payload: unknown, scope = context) => ({
  ...scope,
  portId,
  payload,
});
const state = (control: unknown = join()): JoinState =>
  unwrap(createJoinState(control, context, 1000));

describe('safe deterministic JSON flow operators', () => {
  it('selects empty/root pointers, escaped and empty keys, canonical array indices, and present null', () => {
    const value = { '': { 'a/b': { '~key': [null, 'second'] } } };
    expect(unwrap(selectJsonPointer(value, ''))).toEqual({ found: true, value });
    expect(unwrap(selectJsonPointer(value, '//a~1b/~0key/0'))).toEqual({
      found: true,
      value: null,
    });
    expect(unwrap(selectJsonPointer(value, '//a~1b/~0key/1'))).toEqual({
      found: true,
      value: 'second',
    });
    expect(unwrap(selectJsonPointer({ '~1': 'literal escape' }, '/~01'))).toEqual({
      found: true,
      value: 'literal escape',
    });
    for (const pointer of ['//a~1b/~0key/01', '//a~1b/~0key/-', '//a~1b/~0key/length', '/absent'])
      expect(unwrap(selectJsonPointer(value, pointer))).toEqual({ found: false });
    for (const pointer of ['#/fragment', '/bad~2escape', 'missing-leading-slash'])
      expect(selectJsonPointer(value, pointer).ok).toBe(false);
  });
  it('never traverses prototypes or invokes accessors; literal own prototype-named data remains usable', () => {
    expect(unwrap(selectJsonPointer({}, '/constructor')).found).toBe(false);
    expect(unwrap(selectJsonPointer({}, '/__proto__/polluted')).found).toBe(false);
    const own: unknown = JSON.parse('{"__proto__":{"value":7},"constructor":"data"}');
    expect(unwrap(selectJsonPointer(own, '/__proto__/value'))).toEqual({ found: true, value: 7 });
    expect(unwrap(selectJsonPointer(own, '/constructor'))).toEqual({ found: true, value: 'data' });
    let invoked = false;
    const getter = Object.defineProperty({}, 'secret', {
      enumerable: true,
      get() {
        invoked = true;
        throw new Error('must not invoke');
      },
    });
    expect(selectJsonPointer(getter, '/secret').ok).toBe(false);
    expect(invoked).toBe(false);
    expect(selectJsonPointer(Object.create({ inherited: true }), '/inherited').ok).toBe(false);
  });
  it('compares JSON structurally without coercion and implements every numeric boundary', () => {
    const own: unknown = JSON.parse('{"__proto__":{"value":7}}');
    expect(unwrap(evaluateCondition({ op: 'equals', path: '', value: own }, own))).toBe(true);
    expect(unwrap(evaluateCondition({ op: 'equals', path: '', value: own }, {}))).toBe(false);
    expect(unwrap(evaluateCondition({ op: 'equals', path: '', value: {} }, own))).toBe(false);
    expect(
      unwrap(
        evaluateCondition(
          { op: 'equals', path: '', value: { b: [1, true], a: null } },
          { a: null, b: [1, true] },
        ),
      ),
    ).toBe(true);
    expect(unwrap(evaluateCondition({ op: 'equals', path: '', value: [1, 2] }, [2, 1]))).toBe(
      false,
    );
    expect(unwrap(evaluateCondition({ op: 'equals', path: '', value: '1' }, 1))).toBe(false);
    expect(unwrap(evaluateCondition({ op: 'boolean', path: '', value: true }, 'true'))).toBe(false);
    expect(unwrap(evaluateCondition({ op: 'boolean', path: '', value: true }, true))).toBe(true);
    expect(unwrap(evaluateCondition({ op: 'exists', path: '/value' }, { value: null }))).toBe(true);
    expect(unwrap(evaluateCondition({ op: 'exists', path: '/missing' }, {}))).toBe(false);
    for (const [op, expected] of [
      ['gt', false],
      ['gte', true],
      ['lt', false],
      ['lte', true],
    ] as const) {
      expect(unwrap(evaluateCondition({ op, path: '', value: 5 }, 5))).toBe(expected);
      expect(unwrap(evaluateCondition({ op, path: '', value: 5 }, '5'))).toBe(false);
      expect(unwrap(evaluateCondition({ op, path: '/missing', value: 5 }, {}))).toBe(false);
    }
    expect(evaluateCondition({ op: 'eval', path: '', script: 'throw new Error()' }, {}).ok).toBe(
      false,
    );
    expect(evaluateCondition({ op: 'gt', path: '', value: Infinity }, 5).ok).toBe(false);
  });
  it('maps immutably with own prototype-named fields and fails missing selections without undefined', () => {
    const input = { data: { array: [1, 2] } };
    const literal = { exact: [false, null] };
    const mapping: unknown = JSON.parse(
      '{"kind":"object","fields":{"__proto__":{"kind":"select","path":"/data"},"copy":{"kind":"literal","value":{"exact":[false,null]}}}}',
    );
    const mapped = unwrap(applyMapping(mapping, input));
    expect(Object.getPrototypeOf(mapped)).toBe(Object.prototype);
    expect(Object.hasOwn(mapped as object, '__proto__')).toBe(true);
    expect(({} as Record<string, unknown>).array).toBeUndefined();
    expect(mapped).toEqual(
      JSON.parse('{"__proto__":{"array":[1,2]},"copy":{"exact":[false,null]}}'),
    );
    const copy = unwrap(applyMapping({ kind: 'identity' }, input)) as typeof input;
    copy.data.array.push(3);
    expect(input.data.array).toEqual([1, 2]);
    const root = unwrap(applyMapping({ kind: 'select', path: '' }, input)) as typeof input;
    root.data.array.push(4);
    expect(input.data.array).toEqual([1, 2]);
    const objectCopy = unwrap(
      applyMapping(
        { kind: 'object', fields: { literal: { kind: 'literal', value: literal } } },
        {},
      ),
    ) as { literal: typeof literal };
    objectCopy.literal.exact.push(true);
    expect(literal.exact).toEqual([false, null]);
    expect(applyMapping({ kind: 'select', path: '/absent' }, input)).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'mapping.missing' }],
    });
  });
  it('bounds cyclic/deep/undefined inputs and mapping expansion before repeated cloning', () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    for (const input of [cycle, { undefined }, new Date(), [NaN]])
      expect(applyMapping({ kind: 'identity' }, input).ok).toBe(false);
    let deep: unknown = {};
    for (let index = 0; index < 70; index++) deep = { deep };
    expect(evaluateCondition({ op: 'exists', path: '' }, deep).ok).toBe(false);
    const expansion = {
      kind: 'object',
      fields: { a: { kind: 'select', path: '/blob' }, b: { kind: 'select', path: '/blob' } },
    };
    expect(applyMapping(expansion, { blob: 'x'.repeat(600_000) })).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'mapping.bounds' }],
    });
    const many = Array.from({ length: 11_000 }, () => 1);
    expect(applyMapping(expansion, { blob: many })).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'mapping.bounds' }],
    });
  });
  it('routes the first matching branch or fallback, validating input and selected output schemas', () => {
    const router = {
      id: 'router',
      kind: 'router',
      name: 'Choose',
      inputPorts: [port('in', 'input', { type: 'number' })],
      outputPorts: [
        port('first', 'output', { type: 'number' }),
        port('second', 'output', { type: 'number' }),
        port('fallback', 'output', { type: 'number' }),
      ],
      routes: [
        { outputPortId: 'first', condition: { op: 'gt', path: '', value: 0 } },
        { outputPortId: 'second', condition: { op: 'gte', path: '', value: 0 } },
      ],
      fallbackPortId: 'fallback',
    };
    expect(unwrap(routePayload(router, 2)).outputPortId).toBe('first');
    expect(unwrap(routePayload(router, 0)).outputPortId).toBe('second');
    expect(unwrap(routePayload(router, -1)).outputPortId).toBe('fallback');
    const noFallback = { ...router };
    Reflect.deleteProperty(noFallback, 'fallbackPortId');
    expect(unwrap(routePayload(noFallback, -1)).outputPortId).toBe(null);
    expect(routePayload(router, '2')).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'payload.input' }],
    });
    expect(
      routePayload(
        {
          ...router,
          outputPorts: router.outputPorts.map((item) => ({ ...item, schema: { type: 'string' } })),
        },
        2,
      ),
    ).toMatchObject({ ok: false, diagnostics: [{ code: 'payload.output' }] });
    expect(routePayload({ ...router, inputPorts: [] }, 2).ok).toBe(false);
    expect(
      routePayload(
        { ...router, routes: [{ outputPortId: 'missing', condition: { op: 'exists', path: '' } }] },
        2,
      ).ok,
    ).toBe(false);
    expect(
      routePayload(
        {
          ...router,
          outputPorts: router.outputPorts.map((item) => ({
            ...item,
            schema: { type: 'unsupported' },
          })),
        },
        2,
      ).ok,
    ).toBe(false);
  });
  it('projects source validation, condition, mapping and target validation in that order', () => {
    const source = port('out', 'output', {
      type: 'object',
      properties: { value: { type: 'number' } },
      required: ['value'],
    });
    const target = port('in', 'input', { type: 'number', minimum: 0 });
    const edge = {
      id: 'edge',
      source: { nodeId: 'a', portId: 'out' },
      target: { nodeId: 'b', portId: 'in' },
      condition: { op: 'gte', path: '/value', value: 0 },
      mapping: { kind: 'select', path: '/value' },
      correlation: 'new',
      queue: 'latest',
      activation: 'immediate',
      delivery: 'on_completion',
    };
    expect(unwrap(projectConnectionPayload(edge, source, target, { value: 7 }))).toMatchObject({
      status: 'delivered',
      payload: 7,
      policy: {
        correlation: 'new',
        queue: 'latest',
        activation: 'immediate',
        delivery: 'on_completion',
      },
    });
    expect(unwrap(projectConnectionPayload(edge, source, target, { value: -1 })).status).toBe(
      'skipped',
    );
    expect(
      projectConnectionPayload(edge, source, target, { value: 'invalid-private-value' }),
    ).toMatchObject({ ok: false, diagnostics: [{ code: 'payload.source' }] });
    expect(
      projectConnectionPayload({ ...edge, condition: { op: 'exists', path: '' } }, source, target, {
        value: -1,
      }),
    ).toMatchObject({ ok: false, diagnostics: [{ code: 'payload.target' }] });
    expect(
      projectConnectionPayload(
        { ...edge, mapping: { kind: 'select', path: '/absent' } },
        source,
        target,
        { value: 1 },
      ),
    ).toMatchObject({ ok: false, diagnostics: [{ code: 'mapping.missing' }] });
    expect(
      unwrap(projectConnectionPayload({ ...edge, enabled: false }, source, target, {})).status,
    ).toBe('skipped');
    expect(projectConnectionPayload(edge, { ...source, direction: 'input' }, target, {}).ok).toBe(
      false,
    );
    expect(projectConnectionPayload(edge, source, { ...target, id: 'different' }, {}).ok).toBe(
      false,
    );
    const invalid = projectConnectionPayload(edge, source, target, {
      value: 'invalid-private-value',
    });
    expect(JSON.stringify(invalid)).not.toContain('invalid-private-value');
  });
  it('validates actual own prototype-named payload fields and never treats inherited fields as required data', () => {
    const edge = {
      id: 'edge',
      source: { nodeId: 'a', portId: 'out' },
      target: { nodeId: 'b', portId: 'in' },
    };
    const source = port('out', 'output', { type: 'object', additionalProperties: false });
    const target = port('in', 'input', {});
    const hostile: unknown = JSON.parse('{"__proto__":{"private":"must-not-echo"}}');
    const result = projectConnectionPayload(edge, source, target, hostile);
    expect(result).toMatchObject({ ok: false, diagnostics: [{ code: 'payload.source' }] });
    expect(JSON.stringify(result)).not.toContain('must-not-echo');
    // Ajv cannot safely compile a named properties.__proto__ entry; a pattern is explicit.
    const declaredSchema: unknown = {
      type: 'object',
      patternProperties: { '^__proto__$': { type: 'number' } },
      required: ['__proto__'],
      additionalProperties: false,
    };
    const declared = port('out', 'output', declaredSchema);
    expect(
      unwrap(projectConnectionPayload(edge, declared, target, JSON.parse('{"__proto__":7}')))
        .status,
    ).toBe('delivered');
    expect(
      projectConnectionPayload(edge, declared, target, JSON.parse('{"__proto__":"wrong-type"}')),
    ).toMatchObject({ ok: false, diagnostics: [{ code: 'payload.source' }] });
    expect(
      projectConnectionPayload(
        edge,
        port('out', 'output', { type: 'object', required: ['constructor'] }),
        target,
        {},
      ),
    ).toMatchObject({ ok: false, diagnostics: [{ code: 'payload.source' }] });
    expect(
      projectConnectionPayload(
        edge,
        port('out', 'output', { type: 'object', required: ['__proto__'] }),
        target,
        {},
      ),
    ).toMatchObject({ ok: false, diagnostics: [{ code: 'payload.source' }] });
    const mapped = projectConnectionPayload(
      {
        ...edge,
        mapping: JSON.parse(
          '{"kind":"object","fields":{"own":{"kind":"literal","value":{"__proto__":{"safe":true}}}}}',
        ),
      },
      port('out', 'output'),
      target,
      {},
    );
    expect(unwrap(mapped).payload).toEqual(JSON.parse('{"own":{"__proto__":{"safe":true}}}'));
  });
});

describe('serializable bounded correlated join reducer', () => {
  it('preserves null and absent optional ports, produces immutable bundles and terminal state', () => {
    const initial = state();
    const delivery = deliver('left', null);
    const first = unwrap(acceptJoinInput(join(), initial, delivery, 1001));
    expect(first.effect).toEqual({ kind: 'waiting', missingPortIds: ['right'] });
    expect(initial.inputs).toEqual([]);
    expect(initial.updatedAtMs).toBe(1000);
    const saved: unknown = JSON.parse(JSON.stringify(first.state));
    const completed = unwrap(acceptJoinInput(join(), saved, deliver('right', 5), 1002));
    expect(completed.state.status).toBe('emitted');
    expect(completed.effect).toEqual({
      kind: 'emitted',
      inputs: [
        { portId: 'left', values: [null] },
        { portId: 'right', values: [5] },
      ],
      partial: false,
      missingPortIds: [],
    });
    expect(completed.state.inputs.map((entry) => entry.portId)).not.toContain('optional');
    if (completed.effect.kind !== 'emitted') throw new Error('Expected emitted fixture');
    completed.effect.inputs[0]!.values.push('changed');
    expect(completed.state.inputs[0]!.values).toEqual([null]);
    expect(first.state.inputs).toEqual([{ portId: 'left', values: [null] }]);
    expect(acceptJoinInput(join(), completed.state, deliver('right', 6), 1003)).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'join.terminal' }],
    });
    expect(evaluateJoinTimeout(join(), completed.state, 1200).ok).toBe(false);
  });
  it('rejects cross-run, cross-node and cross-correlation deliveries without mutation', () => {
    const initial = state();
    for (const scope of [
      { ...context, runId: 'other' },
      { ...context, nodeId: 'other' },
      { ...context, correlationId: 'other' },
    ])
      expect(acceptJoinInput(join(), initial, deliver('left', 'value', scope), 1001)).toMatchObject(
        { ok: false, diagnostics: [{ code: 'join.scope' }] },
      );
    expect(initial).toEqual(state());
    expect(createJoinState(join(), { ...context, nodeId: 'other' }, 1000).ok).toBe(false);
    expect(acceptJoinInput(join(), initial, deliver('absent', 4), 1001).ok).toBe(false);
    expect(acceptJoinInput(join(), initial, deliver('right', null), 1001)).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'join.payload' }],
    });
  });
  it('rejects duplicate cardinality-one arrivals and separates many bundles from array payloads', () => {
    const first = unwrap(acceptJoinInput(join(), state(), deliver('left', 'one'), 1001));
    expect(acceptJoinInput(join(), first.state, deliver('left', 'two'), 1002)).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'join.duplicate' }],
    });
    const control = join({
      inputPorts: [
        port(
          'left',
          'input',
          { type: 'array', items: { type: 'number' } },
          { cardinality: 'many' },
        ),
        port('right', 'input', { type: 'number' }),
      ],
    });
    const a = unwrap(acceptJoinInput(control, state(control), deliver('left', [1, 2]), 1001));
    const b = unwrap(acceptJoinInput(control, a.state, deliver('left', [3]), 1002));
    const ready = unwrap(acceptJoinInput(control, b.state, deliver('right', 5), 1003));
    expect(ready.state.inputs[0]!.values).toEqual([[1, 2], [3]]);
    expect(a.state.inputs[0]!.values).toEqual([[1, 2]]);
  });
  it('injects time and returns explicit missing/failed/partial effects at the exact deadline', () => {
    const waiting = unwrap(evaluateJoinTimeout(join(), state(), 1099));
    expect(waiting.effect).toEqual({ kind: 'waiting', missingPortIds: ['left', 'right'] });
    const expired = unwrap(evaluateJoinTimeout(join(), waiting.state, 1100));
    expect(expired.state.status).toBe('timed_out');
    expect(expired.effect).toMatchObject({
      kind: 'failed',
      missingPortIds: ['left', 'right'],
      diagnostics: [{ code: 'join.timeout' }],
    });
    const control = join({ onTimeout: 'emit_partial' });
    const first = unwrap(acceptJoinInput(control, state(control), deliver('left', null), 1001));
    const partial = unwrap(evaluateJoinTimeout(control, first.state, 1100));
    expect(partial.effect).toEqual({
      kind: 'emitted',
      inputs: [{ portId: 'left', values: [null] }],
      partial: true,
      missingPortIds: ['right'],
    });
    const late = unwrap(acceptJoinInput(control, first.state, deliver('right', 9), 1100));
    expect(late.effect).toEqual(partial.effect);
    expect(late.state.inputs).toEqual(first.state.inputs);
    expect(evaluateJoinTimeout(control, first.state, 1000)).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'join.clock' }],
    });
    expect(createJoinState(control, context, Number.MAX_SAFE_INTEGER).ok).toBe(false);
  });
  it('bounds counts and bytes, revalidates reloaded state and rejects malformed control definitions', () => {
    const control = join({
      inputPorts: [
        port('left', 'input', { type: 'string' }, { cardinality: 'many' }),
        port('right', 'input', { type: 'number' }),
      ],
    });
    const first = unwrap(
      acceptJoinInput(control, state(control), deliver('left', 'one'), 1001, { maxValues: 1 }),
    );
    expect(
      acceptJoinInput(control, first.state, deliver('left', 'two'), 1002, { maxValues: 1 }),
    ).toMatchObject({ ok: false, diagnostics: [{ code: 'join.bounds' }] });
    expect(
      acceptJoinInput(control, state(control), deliver('left', 'x'.repeat(400)), 1001, {
        maxBytes: 300,
      }),
    ).toMatchObject({ ok: false, diagnostics: [{ code: 'join.bounds' }] });
    expect(first.state.inputs[0]!.values).toEqual(['one']);
    expect(createJoinState(control, context, 1000, { maxBytes: 5 }).ok).toBe(false);
    expect(createJoinState(control, context, 1000, { maxValues: 0 }).ok).toBe(false);
    expect(createJoinState(control, context, 1000, { maxBytes: 5_000_000 }).ok).toBe(false);
    expect(
      acceptJoinInput(
        control,
        { ...first.state, inputs: [{ portId: 'left', values: [null] }] },
        deliver('right', 1),
        1002,
      ).ok,
    ).toBe(false);
    expect(
      acceptJoinInput(
        control,
        { ...first.state, status: { toString: 'hostile' } },
        deliver('right', 1),
        1002,
      ).ok,
    ).toBe(false);
    expect(createJoinState({ ...control, correlation: 'mix_groups' }, context, 1000).ok).toBe(
      false,
    );
    expect(createJoinState({ ...control, inputPorts: [] }, context, 1000).ok).toBe(false);
    expect(
      createJoinState(
        { ...control, inputPorts: [port('bad', 'input', { type: 'invalid' })] },
        context,
        1000,
      ).ok,
    ).toBe(false);
    let deep: unknown = {};
    for (let index = 0; index < 70; index++) deep = { deep };
    expect(
      acceptJoinInput(control, state(control), { ...deliver('left', 'value'), payload: deep }, 1001)
        .ok,
    ).toBe(false);
  });
  it('checks byte budgets after clock updates as well as payload accumulation', () => {
    const initial = unwrap(createJoinState(join(), context, 0));
    const maxBytes = JSON.stringify(initial).length;
    expect(evaluateJoinTimeout(join(), initial, 10, { maxBytes })).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'join.bounds' }],
    });
    expect(evaluateJoinTimeout(join(), initial, 100, { maxBytes })).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'join.bounds' }],
    });
    expect(initial.updatedAtMs).toBe(0);
  });
});
