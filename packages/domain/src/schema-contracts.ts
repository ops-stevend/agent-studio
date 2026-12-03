import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import { fullFormats } from 'ajv-formats/dist/formats.js';

import { checkJsonBounds } from './json-bounds.js';
export { checkJsonBounds } from './json-bounds.js';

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
    ownProperties: true,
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
          if (name === '__proto__') {
            issues.push(
              diagnostic(
                'schema.unsupported_property',
                `${path}/${key}`,
                'Prototype-named schema map entries are unsupported; use a pattern or additional-properties contract',
              ),
            );
            continue;
          }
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
  // Record parsers may normalize special property names. Inspect and compile the
  // bounded original schema so no user-defined contract property disappears.
  inspect(schema as JsonSchema, '');
  if (issues.length) return issues;
  try {
    compile(schema as JsonSchema);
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
    // Validate the value that will actually be routed, including own __proto__ keys.
    if (validate(payload)) return [];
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
