import { type JsonSchema, type JsonValue } from './common.js';
import { MappingSchema, SwarmDefinitionSchema } from './definitions.js';
import { checkJsonBounds, validateJsonSchema, validatePayload } from './schema-contracts.js';

export interface SchemaCompatibility {
  status: 'compatible' | 'incompatible' | 'unknown';
  reasonCode: string;
}
const result = (
  status: SchemaCompatibility['status'],
  reasonCode: string,
): SchemaCompatibility => ({ status, reasonCode });
const annotations = new Set(['title', 'description', 'default', 'examples', '$comment', '$schema']);
const supported = new Set([
  'type',
  'enum',
  'const',
  'properties',
  'required',
  'additionalProperties',
  'items',
]);
const types = ['null', 'boolean', 'number', 'integer', 'string', 'object', 'array'];
function declaredTypes(schema: Exclude<JsonSchema, boolean>): string[] | undefined {
  const value = schema.type;
  if (typeof value === 'string') return [value];
  if (Array.isArray(value) && value.every((entry) => typeof entry === 'string'))
    return value as string[];
  return undefined;
}
function objectMap(value: JsonValue | undefined): Record<string, JsonValue> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
function asSchema(value: JsonValue | undefined): JsonSchema {
  return typeof value === 'boolean' ||
    (value !== null && typeof value === 'object' && !Array.isArray(value))
    ? value
    : true;
}
function compare(source: JsonSchema, target: JsonSchema, depth: number): SchemaCompatibility {
  if (depth > 48) return result('unknown', 'schema.depth');
  if (source === false || target === true)
    return result('compatible', 'schema.unconstrained_target');
  if (JSON.stringify(source) === JSON.stringify(target))
    return result('compatible', 'schema.identical');
  // Finite source schemas can be checked exactly without claiming general subsumption.
  if (
    typeof source === 'object' &&
    (Object.hasOwn(source, 'const') || Array.isArray(source.enum))
  ) {
    const values = Object.hasOwn(source, 'const') ? [source.const!] : (source.enum as JsonValue[]);
    const possible = values.filter((value) => validatePayload(source, value).length === 0);
    return possible.every((value) => validatePayload(target, value).length === 0)
      ? result('compatible', 'schema.finite_values')
      : result('incompatible', 'schema.finite_value_rejected');
  }
  for (const schema of [source, target]) {
    if (
      typeof schema === 'object' &&
      Object.keys(schema).some((key) => !supported.has(key) && !annotations.has(key))
    )
      return result('unknown', 'schema.unsupported_keyword');
  }
  if (typeof target === 'object' && Object.keys(target).every((key) => annotations.has(key)))
    return result('compatible', 'schema.unconstrained_target');
  if (target === false) return result('incompatible', 'schema.rejects_all');
  if (source === true) return result('incompatible', 'schema.unconstrained_source');
  const sourceTypes = declaredTypes(source);
  const targetTypes = declaredTypes(target);
  if (
    targetTypes &&
    (!sourceTypes ||
      !sourceTypes.every(
        (type) =>
          targetTypes.includes(type) || (type === 'integer' && targetTypes.includes('number')),
      ))
  )
    return result('incompatible', 'schema.type');
  if (Object.hasOwn(target, 'const') || Object.hasOwn(target, 'enum'))
    return result('unknown', 'schema.target_finite_values');
  const applicable = sourceTypes ?? types;
  const childResults: SchemaCompatibility[] = [];
  if (applicable.includes('array'))
    childResults.push(compare(asSchema(source.items), asSchema(target.items), depth + 1));
  if (applicable.includes('object')) {
    const sourceProperties = objectMap(source.properties);
    const targetProperties = objectMap(target.properties);
    const sourceRequired = Array.isArray(source.required) ? source.required : [];
    const targetRequired = Array.isArray(target.required) ? target.required : [];
    if (targetRequired.some((name) => !sourceRequired.includes(name)))
      return result('incompatible', 'schema.required_property');
    const sourceAdditional = asSchema(source.additionalProperties);
    const targetAdditional = asSchema(target.additionalProperties);
    for (const [key, targetProperty] of Object.entries(targetProperties)) {
      const sourceProperty = Object.hasOwn(sourceProperties, key)
        ? asSchema(sourceProperties[key])
        : sourceAdditional;
      childResults.push(compare(sourceProperty, asSchema(targetProperty), depth + 1));
    }
    for (const [key, sourceProperty] of Object.entries(sourceProperties))
      if (!Object.hasOwn(targetProperties, key))
        childResults.push(compare(asSchema(sourceProperty), targetAdditional, depth + 1));
    childResults.push(compare(sourceAdditional, targetAdditional, depth + 1));
  }
  if (childResults.some((entry) => entry.status === 'incompatible'))
    return result('incompatible', 'schema.nested_contract');
  if (childResults.some((entry) => entry.status === 'unknown'))
    return result('unknown', 'schema.nested_unknown');
  return result('compatible', 'schema.supported_subset');
}

/** Conservative inclusion for a documented subset; actual payloads still require validation. */
export function compareSchemas(source: unknown, target: unknown): SchemaCompatibility {
  if (
    checkJsonBounds({ source, target }, 262_144).length ||
    validateJsonSchema(source).length ||
    validateJsonSchema(target).length
  )
    return result('unknown', 'schema.invalid');
  return compare(source as JsonSchema, target as JsonSchema, 0);
}

function selectedSchema(source: JsonSchema, pointer: string): JsonSchema | undefined {
  if (pointer === '') return source;
  let current = source;
  for (const segment of pointer
    .slice(1)
    .split('/')
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    if (typeof current === 'boolean') return undefined;
    // Constraints/combinators can change presence and shape: do not infer through them.
    if (Object.keys(current).some((key) => !supported.has(key) && !annotations.has(key)))
      return undefined;
    if (current.type === 'object') {
      const properties = objectMap(current.properties);
      if (
        !Object.hasOwn(properties, segment) ||
        !Array.isArray(current.required) ||
        !current.required.includes(segment)
      )
        return undefined;
      current = asSchema(properties[segment]);
    } else return undefined; // Array index existence requires bounds analysis outside this subset.
  }
  return current;
}

export function mappedSchemaCompatibility(
  source: unknown,
  target: unknown,
  mapping: unknown,
): SchemaCompatibility {
  if (
    checkJsonBounds({ source, target, mapping }, 393_216).length ||
    validateJsonSchema(source).length ||
    validateJsonSchema(target).length
  )
    return result('unknown', 'schema.invalid');
  const parsed = MappingSchema.safeParse(mapping);
  if (!parsed.success) return result('unknown', 'mapping.invalid');
  if (parsed.data.kind === 'identity') return compareSchemas(source, target);
  if (parsed.data.kind === 'select') {
    const selected = selectedSchema(source as JsonSchema, parsed.data.path);
    return selected === undefined
      ? result('unknown', 'mapping.path_unknown')
      : compareSchemas(selected, target);
  }
  const properties: Record<string, JsonValue> = Object.create(null) as Record<string, JsonValue>;
  for (const [key, field] of Object.entries(parsed.data.fields)) {
    const selected =
      field.kind === 'literal'
        ? { const: field.value }
        : selectedSchema(source as JsonSchema, field.path);
    if (selected === undefined) return result('unknown', 'mapping.path_unknown');
    properties[key] = selected;
  }
  return compareSchemas(
    { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
    target,
  );
}

export interface DataCycleAnalysis {
  feedbackEdgeIds: string[];
  components: string[][];
}
/** Iterative SCC traversal over enabled data edges; cycles remain representable. */
export function analyzeDataCycles(swarm: unknown): DataCycleAnalysis {
  if (checkJsonBounds(swarm, 4_194_304).length) return { feedbackEdgeIds: [], components: [] };
  const parsed = SwarmDefinitionSchema.safeParse(swarm);
  if (!parsed.success) return { feedbackEdgeIds: [], components: [] };
  const value = parsed.data;
  const ids = [...value.agentNodes, ...value.controlNodes].map((node) => node.id);
  const forward = new Map(ids.map((id) => [id, [] as string[]]));
  const reverse = new Map(ids.map((id) => [id, [] as string[]]));
  const edges = value.dataConnections.filter(
    (edge) => edge.enabled && forward.has(edge.source.nodeId) && forward.has(edge.target.nodeId),
  );
  for (const edge of edges) {
    forward.get(edge.source.nodeId)!.push(edge.target.nodeId);
    reverse.get(edge.target.nodeId)!.push(edge.source.nodeId);
  }
  const seen = new Set<string>();
  const order: string[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const stack: { id: string; exit: boolean }[] = [{ id, exit: false }];
    while (stack.length) {
      const entry = stack.pop()!;
      if (entry.exit) {
        order.push(entry.id);
        continue;
      }
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      stack.push({ id: entry.id, exit: true });
      for (const child of forward.get(entry.id)!)
        if (!seen.has(child)) stack.push({ id: child, exit: false });
    }
  }
  seen.clear();
  const components: string[][] = [];
  while (order.length) {
    const id = order.pop()!;
    if (seen.has(id)) continue;
    const component: string[] = [];
    const stack = [id];
    while (stack.length) {
      const next = stack.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      component.push(next);
      for (const child of reverse.get(next)!) if (!seen.has(child)) stack.push(child);
    }
    if (
      component.length > 1 ||
      edges.some((edge) => edge.source.nodeId === id && edge.target.nodeId === id)
    )
      components.push(component.sort());
  }
  components.sort((a, b) => a[0]!.localeCompare(b[0]!));
  const membership = new Map(
    components.flatMap((component, index) => component.map((id) => [id, index] as const)),
  );
  const feedbackEdgeIds = edges
    .filter(
      (edge) =>
        membership.has(edge.source.nodeId) &&
        membership.get(edge.source.nodeId) === membership.get(edge.target.nodeId),
    )
    .map((edge) => edge.id)
    .sort();
  return { feedbackEdgeIds, components };
}
