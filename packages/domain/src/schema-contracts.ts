import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import { fullFormats } from 'ajv-formats/dist/formats.js';

import { JsonSchemaSchema, JsonValueSchema, type JsonSchema } from './common.js';

export interface ValidationDiagnostic {
  severity: 'error';
  code: string;
  path: string;
  message: string;
}

const diagnostic = (code: string, path: string, message: string): ValidationDiagnostic => ({
  severity: 'error',
  code,
  path,
  message,
});
const DIALECT = 'https://json-schema.org/draft/2020-12/schema';
const validators = new Map<string, ValidateFunction>();
function compile(schema: JsonSchema): ValidateFunction {
  const key = JSON.stringify(schema);
  const cached = validators.get(key);
  if (cached) return cached;
  const ajv = new Ajv2020({
    allErrors: true,
    strict: false,
    coerceTypes: false,
    useDefaults: false,
    removeAdditional: false,
    addUsedSchema: false,
    logger: false,
  });
  for (const [name, format] of Object.entries(fullFormats)) ajv.addFormat(name, format);
  const validate = ajv.compile(schema);
  if ('$async' in validate && validate.$async)
    throw new Error('Asynchronous schemas are not supported');
  if (validators.size >= 64) validators.delete(validators.keys().next().value!);
  validators.set(key, validate);
  return validate;
}

/** Bound plain JSON before passing it to recursive schema parsers or compilers. */
export function checkJsonBounds(value: unknown, maxBytes = 1_048_576): ValidationDiagnostic[] {
  const seen = new WeakSet<object>();
  let nodes = 0;
  let approximateBytes = 0;
  const visit = (item: unknown, depth: number): boolean => {
    if (++nodes > 20_000 || depth > 64) return false;
    if (
      item === null ||
      typeof item === 'boolean' ||
      (typeof item === 'number' && Number.isFinite(item))
    )
      return true;
    if (typeof item === 'string') {
      approximateBytes += item.length;
      return approximateBytes <= maxBytes;
    }
    if (typeof item !== 'object' || seen.has(item)) return false;
    if (Array.isArray(item) && item.length > 20_000) return false;
    if (Array.isArray(item) && Object.getPrototypeOf(item) !== Array.prototype) return false;
    if (
      !Array.isArray(item) &&
      Object.getPrototypeOf(item) !== Object.prototype &&
      Object.getPrototypeOf(item) !== null
    )
      return false;
    seen.add(item);
    const keys = Reflect.ownKeys(item);
    if (Array.isArray(item) && keys.length !== item.length + 1) return false;
    const valid = keys.every((key) => {
      if (typeof key !== 'string') return false;
      if (Array.isArray(item) && key === 'length') return true;
      if (Array.isArray(item) && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= item.length))
        return false;
      approximateBytes += key.length;
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      return (
        descriptor !== undefined &&
        descriptor.enumerable === true &&
        'value' in descriptor &&
        approximateBytes <= maxBytes &&
        visit(descriptor.value, depth + 1)
      );
    });
    seen.delete(item);
    return valid;
  };
  if (!visit(value, 0))
    return [
      diagnostic(
        'json.bounds',
        '',
        'Expected finite plain JSON within depth 64, 20,000 values, and configured size limits',
      ),
    ];
  let bytes = 0;
  for (const character of JSON.stringify(value)) {
    const code = character.codePointAt(0)!;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
    if (bytes > maxBytes) return [diagnostic('json.size', '', `JSON exceeds ${maxBytes} bytes`)];
  }
  return [];
}

export function validateJsonSchema(schema: unknown): ValidationDiagnostic[] {
  const bounds = checkJsonBounds(schema, 131_072);
  if (bounds.length) return bounds;
  const parsed = JsonSchemaSchema.safeParse(schema);
  if (!parsed.success)
    return [diagnostic('schema.shape', '', 'A JSON Schema must be a Boolean or a JSON object')];
  const issues: ValidationDiagnostic[] = [];
  // Inspect schema-bearing locations only: '$ref' inside defaults/examples is data.
  const inspect = (value: JsonSchema, path: string): void => {
    if (typeof value === 'boolean') return;
    if ('$async' in value)
      issues.push(
        diagnostic('schema.async', path, 'Asynchronous JSON Schema extensions are not supported'),
      );
    if ('$schema' in value && value.$schema !== DIALECT)
      issues.push(
        diagnostic('schema.dialect', path, 'Only JSON Schema draft 2020-12 is supported'),
      );
    for (const key of ['$ref', '$dynamicRef']) {
      const ref = value[key];
      if (typeof ref === 'string' && !ref.startsWith('#'))
        issues.push(
          diagnostic(
            'schema.external_ref',
            `${path}/${key}`,
            'Only document-local schema references are allowed',
          ),
        );
    }
    for (const key of ['properties', 'patternProperties', '$defs', 'dependentSchemas']) {
      const map = value[key];
      if (map && typeof map === 'object' && !Array.isArray(map)) {
        for (const [name, child] of Object.entries(map)) {
          if (
            typeof child === 'boolean' ||
            (child && typeof child === 'object' && !Array.isArray(child))
          )
            inspect(child, `${path}/${key}/${name}`);
        }
      }
    }
    for (const key of [
      'items',
      'contains',
      'additionalProperties',
      'unevaluatedProperties',
      'unevaluatedItems',
      'propertyNames',
      'if',
      'then',
      'else',
      'not',
      'contentSchema',
    ]) {
      const child = value[key];
      if (
        typeof child === 'boolean' ||
        (child && typeof child === 'object' && !Array.isArray(child))
      )
        inspect(child, `${path}/${key}`);
    }
    for (const key of ['allOf', 'anyOf', 'oneOf', 'prefixItems']) {
      const children = value[key];
      if (Array.isArray(children))
        children.forEach((child, index) => {
          if (
            typeof child === 'boolean' ||
            (child && typeof child === 'object' && !Array.isArray(child))
          )
            inspect(child, `${path}/${key}/${index}`);
        });
    }
  };
  inspect(parsed.data, '');
  if (issues.length) return issues;
  try {
    compile(parsed.data);
    return [];
  } catch {
    return [
      diagnostic(
        'schema.compile',
        '',
        'Schema cannot be compiled; check references and supported keywords',
      ),
    ];
  }
}

export function validatePayload(schema: unknown, payload: unknown): ValidationDiagnostic[] {
  const issues = validateJsonSchema(schema);
  if (issues.length) return issues;
  const bounds = checkJsonBounds(payload);
  if (bounds.length) return bounds;
  const parsed = JsonValueSchema.safeParse(payload);
  if (!parsed.success) return [diagnostic('payload.json', '', 'Payload must be plain JSON')];
  try {
    const validate = compile(schema as JsonSchema);
    if (validate(parsed.data)) return [];
    return (validate.errors ?? []).map((error) =>
      diagnostic(
        'payload.invalid',
        error.instancePath,
        error.message ?? 'Payload does not match its contract',
      ),
    );
  } catch {
    return [
      diagnostic('payload.validation', '', 'Could not validate payload against its contract'),
    ];
  }
}
