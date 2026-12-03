import {
  checkJsonBounds,
  ConditionSchema,
  MappingSchema,
  JsonPointerSchema,
  ControlNodeSchema,
  DataConnectionSchema,
  PortDefinitionSchema,
  IdSchema,
  validatePayload,
  type JsonValue,
  type Mapping,
  type Condition,
  type ControlNode,
  type PortDefinition,
} from '@swarm-studio/domain';

export interface OperatorDiagnostic {
  severity: 'error';
  code: string;
  path: string;
  message: string;
}
export type OperatorResult<T> =
  { ok: true; value: T } | { ok: false; diagnostics: OperatorDiagnostic[] };
const success = <T>(value: T): OperatorResult<T> => ({ ok: true, value });
const diagnostic = (code: string, path: string, message: string): OperatorDiagnostic => ({
  severity: 'error',
  code,
  path,
  message,
});
const failure = <T = never>(code: string, path: string, message: string): OperatorResult<T> => ({
  ok: false,
  diagnostics: [diagnostic(code, path, message)],
});
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function bounded(value: unknown, bytes = 1_048_576): boolean {
  try {
    return checkJsonBounds(value, bytes).length === 0;
  } catch {
    return false;
  }
}
const payloadErrors = (
  port: PortDefinition,
  payload: unknown,
  code: string,
): OperatorDiagnostic[] =>
  validatePayload(port.schema, payload).map((issue) =>
    diagnostic(code, issue.path, 'Payload does not match the declared port schema'),
  );

export type PointerSelection = { found: true; value: JsonValue } | { found: false };
function select(value: JsonValue, pointer: string): PointerSelection {
  let current = value;
  if (pointer === '') return { found: true, value: current };
  for (const encoded of pointer.slice(1).split('/')) {
    const key = encoded.replace(/~1/g, '/').replace(/~0/g, '~');
    if (current === null || typeof current !== 'object') return { found: false };
    if (
      Array.isArray(current) &&
      (!/^(0|[1-9]\d*)$/.test(key) || !Number.isSafeInteger(Number(key)))
    )
      return { found: false };
    if (!Object.hasOwn(current, key)) return { found: false };
    current = (current as Record<string, JsonValue>)[key]!;
  }
  return { found: true, value: current };
}
/** Own JSON properties only. A present null and a missing pointer are distinct. */
export function selectJsonPointer(
  value: unknown,
  pointer: unknown,
): OperatorResult<PointerSelection> {
  if (!bounded(value))
    return failure('json.bounds', '', 'Payload exceeds plain JSON resource limits');
  const parsed = JsonPointerSchema.safeParse(pointer);
  if (!parsed.success)
    return failure('pointer.invalid', '/pointer', 'Expected an RFC 6901 JSON Pointer');
  const selected = select(value as JsonValue, parsed.data);
  return success(selected.found ? { found: true, value: clone(selected.value) } : selected);
}
function equal(left: JsonValue, right: JsonValue): boolean {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object')
    return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length && left.every((entry, index) => equal(entry, right[index]!))
    );
  const a = left as Record<string, JsonValue>;
  const b = right as Record<string, JsonValue>;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((key) => Object.hasOwn(b, key) && equal(a[key]!, b[key]!))
  );
}
function conditionMatches(condition: Condition, value: JsonValue): boolean {
  const selected = select(value, condition.path);
  if (condition.op === 'exists') return selected.found;
  if (!selected.found) return false;
  if (condition.op === 'equals') return equal(selected.value, condition.value);
  if (condition.op === 'boolean')
    return typeof selected.value === 'boolean' && selected.value === condition.value;
  if (typeof selected.value !== 'number') return false;
  switch (condition.op) {
    case 'gt':
      return selected.value > condition.value;
    case 'gte':
      return selected.value >= condition.value;
    case 'lt':
      return selected.value < condition.value;
    case 'lte':
      return selected.value <= condition.value;
  }
}
function parseCondition(raw: unknown): OperatorResult<Condition> {
  if (!bounded(raw))
    return failure('json.bounds', '/condition', 'Condition exceeds plain JSON resource limits');
  const parsed = ConditionSchema.safeParse(raw);
  if (!parsed.success)
    return failure(
      'condition.invalid',
      '/condition',
      'Condition must use a supported declarative comparison',
    );
  // Preserve literal own JSON properties: recursive record parsers may omit __proto__.
  if (parsed.data.op === 'equals')
    return success({ ...parsed.data, value: clone((raw as { value: JsonValue }).value) });
  return success(parsed.data);
}
export function evaluateCondition(condition: unknown, value: unknown): OperatorResult<boolean> {
  if (!bounded(condition) || !bounded(value))
    return failure('json.bounds', '', 'Condition or payload exceeds plain JSON resource limits');
  const parsed = parseCondition(condition);
  return parsed.ok ? success(conditionMatches(parsed.value, value as JsonValue)) : parsed;
}
function valueCount(value: JsonValue): number {
  return value !== null && typeof value === 'object'
    ? 1 + Object.values(value).reduce<number>((sum, child) => sum + valueCount(child), 0)
    : 1;
}
function utf8Bytes(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}
function mapValue(mapping: Mapping, value: JsonValue): OperatorResult<JsonValue> {
  if (mapping.kind === 'identity') return success(clone(value));
  if (mapping.kind === 'select') {
    const selected = select(value, mapping.path);
    return selected.found
      ? success(clone(selected.value))
      : failure('mapping.missing', '/mapping/path', 'Selected payload path does not exist');
  }
  const entries: [string, JsonValue][] = [];
  let bytes = 2;
  let nodes = 1;
  for (const [key, field] of Object.entries(mapping.fields)) {
    const selected =
      field.kind === 'literal'
        ? { found: true as const, value: field.value }
        : select(value, field.path);
    if (!selected.found)
      return failure(
        'mapping.missing',
        '/mapping/fields',
        'An object mapping selects a payload path that does not exist',
      );
    // Check expansion before cloning repeated selections; a small mapping may amplify its input.
    bytes +=
      utf8Bytes(JSON.stringify(key)) +
      1 +
      utf8Bytes(JSON.stringify(selected.value)) +
      (entries.length ? 1 : 0);
    nodes += valueCount(selected.value);
    if (bytes > 1_048_576 || nodes > 20_000)
      return failure('mapping.bounds', '/mapping', 'Mapped payload exceeds resource limits');
    entries.push([key, clone(selected.value)]);
  }
  const result: JsonValue = Object.fromEntries(entries);
  return bounded(result)
    ? success(result)
    : failure('mapping.bounds', '/mapping', 'Mapped payload exceeds resource limits');
}
function parseMapping(raw: unknown): OperatorResult<Mapping> {
  if (!bounded(raw))
    return failure('json.bounds', '/mapping', 'Mapping exceeds plain JSON resource limits');
  const parsed = MappingSchema.safeParse(raw);
  if (!parsed.success)
    return failure(
      'mapping.invalid',
      '/mapping',
      'Expected an identity, selection, or declarative object mapping',
    );
  if (parsed.data.kind !== 'object') return success(parsed.data);
  const fields: [string, Extract<Mapping, { kind: 'object' }>['fields'][string]][] = [];
  for (const [key, field] of Object.entries((raw as { fields: Record<string, unknown> }).fields)) {
    // Validate every own entry under a neutral key, including prototype-named entries.
    const entry = MappingSchema.safeParse({ kind: 'object', fields: { entry: field } });
    if (!entry.success || entry.data.kind !== 'object')
      return failure(
        'mapping.invalid',
        '/mapping/fields',
        'Expected a declarative selection or literal field mapping',
      );
    const result = entry.data.fields.entry!;
    fields.push([
      key,
      result.kind === 'literal'
        ? { ...result, value: clone((field as { value: JsonValue }).value) }
        : result,
    ]);
  }
  return success({ kind: 'object', fields: Object.fromEntries(fields) });
}
export function applyMapping(mapping: unknown, value: unknown): OperatorResult<JsonValue> {
  if (!bounded(mapping) || !bounded(value))
    return failure('json.bounds', '', 'Mapping or payload exceeds plain JSON resource limits');
  const parsed = parseMapping(mapping);
  return parsed.ok ? mapValue(parsed.value, value as JsonValue) : parsed;
}
function declaredPort(raw: unknown, parsed: PortDefinition): PortDefinition {
  // Keep the declared JSON Schema, including legitimate own prototype-named properties.
  return { ...parsed, schema: clone((raw as { schema: PortDefinition['schema'] }).schema) };
}
function declaredControl<T extends ControlNode>(raw: unknown, parsed: T): T {
  const original = raw as { inputPorts?: unknown[]; outputPorts?: unknown[] };
  return {
    ...parsed,
    inputPorts: parsed.inputPorts.map((port, index) =>
      declaredPort(original.inputPorts![index], port),
    ),
    outputPorts: parsed.outputPorts.map((port, index) =>
      declaredPort(original.outputPorts![index], port),
    ),
  };
}
function inputPort(control: ControlNode, inputPortId?: string): PortDefinition | undefined {
  return inputPortId === undefined
    ? control.inputPorts.length === 1
      ? control.inputPorts[0]
      : undefined
    : control.inputPorts.find((port) => port.id === inputPortId);
}
export interface RouterProjection {
  outputPortId: string | null;
  payload: JsonValue;
}
/** Ordered routes use the first matching branch, followed by the explicit fallback. */
export function routePayload(
  router: unknown,
  value: unknown,
  inputPortId?: string,
): OperatorResult<RouterProjection> {
  if (!bounded(router, 4_194_304) || !bounded(value))
    return failure('json.bounds', '', 'Router or payload exceeds plain JSON resource limits');
  const parsed = ControlNodeSchema.safeParse(router);
  if (!parsed.success || parsed.data.kind !== 'router')
    return failure('router.invalid', '/router', 'Expected a valid router control definition');
  const control = declaredControl(router, parsed.data);
  const input = inputPort(control, inputPortId);
  if (!input)
    return failure(
      'control.input',
      '/inputPorts',
      'Select an existing input port; implicit selection requires exactly one input',
    );
  const errors = payloadErrors(input, value, 'payload.input');
  if (errors.length) return { ok: false, diagnostics: errors };
  let route: (typeof control.routes)[number] | undefined;
  const rawRoutes = (router as { routes: { condition: unknown }[] }).routes;
  for (const [index, entry] of control.routes.entries()) {
    const condition = parseCondition(rawRoutes[index]!.condition);
    if (!condition.ok) return condition;
    if (conditionMatches(condition.value, value as JsonValue)) {
      route = entry;
      break;
    }
  }
  const outputPortId = route?.outputPortId ?? control.fallbackPortId ?? null;
  if (outputPortId !== null) {
    const output = control.outputPorts.find((port) => port.id === outputPortId)!;
    const outputErrors = payloadErrors(output, value, 'payload.output');
    if (outputErrors.length) return { ok: false, diagnostics: outputErrors };
  }
  return success({ outputPortId, payload: clone(value as JsonValue) });
}
export interface ConnectionProjection {
  status: 'delivered' | 'skipped';
  payload?: JsonValue;
  policy: {
    delivery: 'on_output' | 'on_completion';
    activation: 'none' | 'when_ready' | 'immediate';
    correlation: 'preserve' | 'new';
    queue: 'fifo' | 'latest';
    required: boolean;
  };
}
/** Pure projection only: callers still own event timing, correlation IDs, and durable queues. */
export function projectConnectionPayload(
  connection: unknown,
  sourcePort: unknown,
  targetPort: unknown,
  value: unknown,
): OperatorResult<ConnectionProjection> {
  if (!bounded(connection) || !bounded(sourcePort) || !bounded(targetPort) || !bounded(value))
    return failure(
      'json.bounds',
      '',
      'Connection, port, or payload exceeds plain JSON resource limits',
    );
  const edge = DataConnectionSchema.safeParse(connection);
  const source = PortDefinitionSchema.safeParse(sourcePort);
  const target = PortDefinitionSchema.safeParse(targetPort);
  if (!edge.success || !source.success || !target.success)
    return failure('connection.invalid', '', 'Expected valid connection and port definitions');
  const sourceDefinition = declaredPort(sourcePort, source.data);
  const targetDefinition = declaredPort(targetPort, target.data);
  if (
    sourceDefinition.direction !== 'output' ||
    targetDefinition.direction !== 'input' ||
    sourceDefinition.id !== edge.data.source.portId ||
    targetDefinition.id !== edge.data.target.portId
  )
    return failure(
      'connection.endpoint',
      '',
      'Connection must reference the supplied output and input ports',
    );
  const { delivery, activation, correlation, queue, required } = edge.data;
  const policy = { delivery, activation, correlation, queue, required };
  if (!edge.data.enabled) return success({ status: 'skipped', policy });
  const errors = payloadErrors(sourceDefinition, value, 'payload.source');
  if (errors.length) return { ok: false, diagnostics: errors };
  if (edge.data.condition) {
    const condition = parseCondition((connection as { condition: unknown }).condition);
    if (!condition.ok) return condition;
    if (!conditionMatches(condition.value, value as JsonValue))
      return success({ status: 'skipped', policy });
  }
  const mapping = parseMapping(
    Object.hasOwn(connection as object, 'mapping')
      ? (connection as { mapping: unknown }).mapping
      : edge.data.mapping,
  );
  if (!mapping.ok) return mapping;
  const mapped = mapValue(mapping.value, value as JsonValue);
  if (!mapped.ok) return mapped;
  const targetErrors = payloadErrors(targetDefinition, mapped.value, 'payload.target');
  return targetErrors.length
    ? { ok: false, diagnostics: targetErrors }
    : success({ status: 'delivered', payload: mapped.value, policy });
}

export interface JoinScope {
  runId: string;
  nodeId: string;
  correlationId: string;
}
export interface JoinInput {
  portId: string;
  values: JsonValue[];
}
export interface JoinState extends JoinScope {
  openedAtMs: number;
  updatedAtMs: number;
  status: 'collecting' | 'emitted' | 'timed_out';
  inputs: JoinInput[];
}
export interface JoinDelivery extends JoinScope {
  portId: string;
  payload: JsonValue;
}
export interface JoinBounds {
  maxBytes?: number;
  maxValues?: number;
}
export type JoinEffect =
  | { kind: 'waiting'; missingPortIds: string[] }
  | { kind: 'emitted'; inputs: JoinInput[]; partial: boolean; missingPortIds: string[] }
  | { kind: 'failed'; diagnostics: OperatorDiagnostic[]; missingPortIds: string[] };
export interface JoinReduction {
  state: JoinState;
  effect: JoinEffect;
}
type JoinControl = Extract<ControlNode, { kind: 'join' }>;
function keys(value: object, expected: string[]): boolean {
  return (
    Object.keys(value).length === expected.length &&
    expected.every((key) => Object.hasOwn(value, key))
  );
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function scope(value: unknown): value is JoinScope {
  return (
    object(value) &&
    ['runId', 'nodeId', 'correlationId'].every((key) => IdSchema.safeParse(value[key]).success)
  );
}
function clock(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function limits(raw: JoinBounds): { maxBytes: number; maxValues: number } | undefined {
  if (
    !bounded(raw) ||
    !object(raw) ||
    Object.keys(raw).some((key) => key !== 'maxBytes' && key !== 'maxValues')
  )
    return undefined;
  const maxBytes = Object.hasOwn(raw, 'maxBytes') ? raw.maxBytes : 4_194_304;
  const maxValues = Object.hasOwn(raw, 'maxValues') ? raw.maxValues : 1_000;
  if (
    typeof maxBytes !== 'number' ||
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > 4_194_304 ||
    typeof maxValues !== 'number' ||
    !Number.isSafeInteger(maxValues) ||
    maxValues < 1 ||
    maxValues > 20_000
  )
    return undefined;
  return { maxBytes, maxValues };
}
function joinControl(raw: unknown): JoinControl | undefined {
  if (!bounded(raw, 4_194_304)) return undefined;
  const parsed = ControlNodeSchema.safeParse(raw);
  return parsed.success && parsed.data.kind === 'join' && parsed.data.inputPorts.length > 0
    ? declaredControl(raw, parsed.data)
    : undefined;
}
function stateValid(
  raw: unknown,
  control: JoinControl,
  budget: { maxBytes: number; maxValues: number },
): raw is JoinState {
  if (
    !bounded(raw, budget.maxBytes) ||
    !object(raw) ||
    !keys(raw, [
      'runId',
      'nodeId',
      'correlationId',
      'openedAtMs',
      'updatedAtMs',
      'status',
      'inputs',
    ]) ||
    !scope(raw) ||
    raw.nodeId !== control.id ||
    !clock(raw.openedAtMs) ||
    !clock(raw.updatedAtMs) ||
    raw.updatedAtMs < raw.openedAtMs ||
    typeof raw.status !== 'string' ||
    !['collecting', 'emitted', 'timed_out'].includes(raw.status) ||
    !Array.isArray(raw.inputs)
  )
    return false;
  const seen = new Set<string>();
  let count = 0;
  for (const entry of raw.inputs) {
    if (
      !object(entry) ||
      !keys(entry, ['portId', 'values']) ||
      typeof entry.portId !== 'string' ||
      seen.has(entry.portId) ||
      !Array.isArray(entry.values) ||
      entry.values.length === 0
    )
      return false;
    const port = control.inputPorts.find((candidate) => candidate.id === entry.portId);
    if (!port || (port.cardinality === 'one' && entry.values.length !== 1)) return false;
    seen.add(entry.portId);
    count += entry.values.length;
    if (
      count > budget.maxValues ||
      entry.values.some((value) => payloadErrors(port, value, 'join.payload').length > 0)
    )
      return false;
  }
  return true;
}
function missing(control: JoinControl, state: JoinState): string[] {
  return control.inputPorts
    .filter(
      (port) =>
        port.required &&
        !state.inputs.some((entry) => entry.portId === port.id && entry.values.length > 0),
    )
    .map((port) => port.id);
}
function emitInputs(control: JoinControl, state: JoinState): JoinInput[] {
  return control.inputPorts.flatMap((port) => {
    const entry = state.inputs.find((candidate) => candidate.portId === port.id);
    return entry ? [clone(entry)] : [];
  });
}
function timeout(control: JoinControl, state: JoinState, nowMs: number): JoinReduction {
  const next = clone(state);
  next.updatedAtMs = nowMs;
  const missingPortIds = missing(control, state);
  if (control.onTimeout === 'fail') {
    next.status = 'timed_out';
    return {
      state: next,
      effect: {
        kind: 'failed',
        missingPortIds,
        diagnostics: [
          diagnostic(
            'join.timeout',
            '/inputs',
            'Join timed out before receiving a complete correlated input bundle',
          ),
        ],
      },
    };
  }
  next.status = 'emitted';
  return {
    state: next,
    effect: {
      kind: 'emitted',
      inputs: emitInputs(control, next),
      partial: missingPortIds.length > 0,
      missingPortIds,
    },
  };
}
function finishJoin(
  reduction: JoinReduction,
  budget: { maxBytes: number },
): OperatorResult<JoinReduction> {
  return bounded(reduction.state, budget.maxBytes)
    ? success(reduction)
    : failure('join.bounds', '', 'Join state exceeds configured byte limits');
}
export function createJoinState(
  control: unknown,
  context: unknown,
  nowMs: number,
  bounds: JoinBounds = {},
): OperatorResult<JoinState> {
  const parsed = joinControl(control);
  const budget = limits(bounds);
  if (!parsed || !budget)
    return failure(
      'join.invalid',
      '',
      'Expected a valid join control and bounded accumulation limits',
    );
  if (
    !bounded(context) ||
    !object(context) ||
    !keys(context, ['runId', 'nodeId', 'correlationId']) ||
    !scope(context) ||
    context.nodeId !== parsed.id
  )
    return failure(
      'join.scope',
      '',
      'Join scope must identify its run, node, and correlation group',
    );
  if (!clock(nowMs) || !Number.isSafeInteger(nowMs + parsed.timeoutMs))
    return failure(
      'join.clock',
      '',
      'Join time must be a nonnegative safe integer within the timeout range',
    );
  const state: JoinState = {
    runId: context.runId,
    nodeId: context.nodeId,
    correlationId: context.correlationId,
    openedAtMs: nowMs,
    updatedAtMs: nowMs,
    status: 'collecting',
    inputs: [],
  };
  return bounded(state, budget.maxBytes)
    ? success(state)
    : failure('join.bounds', '', 'Join state exceeds accumulation limits');
}
/** One state belongs to exactly one run/node/correlation. FIFO/latest delivery selection is external. */
export function acceptJoinInput(
  control: unknown,
  state: unknown,
  delivery: unknown,
  nowMs: number,
  bounds: JoinBounds = {},
): OperatorResult<JoinReduction> {
  const parsed = joinControl(control);
  const budget = limits(bounds);
  if (!parsed || !budget || !stateValid(state, parsed, budget))
    return failure('join.invalid', '', 'Expected a valid bounded join definition and state');
  if (state.status !== 'collecting')
    return failure('join.terminal', '', 'Join group has already emitted or timed out');
  if (
    !clock(nowMs) ||
    nowMs < state.updatedAtMs ||
    !Number.isSafeInteger(state.openedAtMs + parsed.timeoutMs)
  )
    return failure('join.clock', '', 'Join time must be monotonic and within the timeout range');
  if (
    !bounded(delivery) ||
    !object(delivery) ||
    !keys(delivery, ['runId', 'nodeId', 'correlationId', 'portId', 'payload']) ||
    !scope(delivery) ||
    delivery.runId !== state.runId ||
    delivery.nodeId !== state.nodeId ||
    delivery.correlationId !== state.correlationId
  )
    return failure(
      'join.scope',
      '',
      'Delivery must match the join run, node, and correlation group',
    );
  const port = parsed.inputPorts.find((candidate) => candidate.id === delivery.portId);
  if (!port)
    return failure('join.port', '/portId', 'Delivery must reference an input port on this join');
  const errors = payloadErrors(port, delivery.payload, 'join.payload');
  if (errors.length) return { ok: false, diagnostics: errors };
  if (nowMs >= state.openedAtMs + parsed.timeoutMs)
    return finishJoin(timeout(parsed, state, nowMs), budget);
  const next = clone(state);
  next.updatedAtMs = nowMs;
  const previous = next.inputs.find((entry) => entry.portId === port.id);
  if (previous && port.cardinality === 'one')
    return failure(
      'join.duplicate',
      '/portId',
      'A cardinality-one input already has a value for this correlation group',
    );
  if (previous) previous.values.push(clone(delivery.payload as JsonValue));
  else next.inputs.push({ portId: port.id, values: [clone(delivery.payload as JsonValue)] });
  if (
    !bounded(next, budget.maxBytes) ||
    next.inputs.reduce((sum, entry) => sum + entry.values.length, 0) > budget.maxValues
  )
    return failure(
      'join.bounds',
      '/inputs',
      'Join accumulation exceeds configured byte or value limits',
    );
  const missingPortIds = missing(parsed, next);
  if (missingPortIds.length > 0)
    return success({ state: next, effect: { kind: 'waiting', missingPortIds } });
  next.status = 'emitted';
  return success({
    state: next,
    effect: {
      kind: 'emitted',
      inputs: emitInputs(parsed, next),
      partial: false,
      missingPortIds: [],
    },
  });
}
export function evaluateJoinTimeout(
  control: unknown,
  state: unknown,
  nowMs: number,
  bounds: JoinBounds = {},
): OperatorResult<JoinReduction> {
  const parsed = joinControl(control);
  const budget = limits(bounds);
  if (!parsed || !budget || !stateValid(state, parsed, budget))
    return failure('join.invalid', '', 'Expected a valid bounded join definition and state');
  if (state.status !== 'collecting')
    return failure('join.terminal', '', 'Join group has already emitted or timed out');
  if (
    !clock(nowMs) ||
    nowMs < state.updatedAtMs ||
    !Number.isSafeInteger(state.openedAtMs + parsed.timeoutMs)
  )
    return failure('join.clock', '', 'Join time must be monotonic and within the timeout range');
  if (nowMs >= state.openedAtMs + parsed.timeoutMs)
    return finishJoin(timeout(parsed, state, nowMs), budget);
  return finishJoin(
    {
      state: { ...clone(state), updatedAtMs: nowMs },
      effect: { kind: 'waiting', missingPortIds: missing(parsed, state) },
    },
    budget,
  );
}
