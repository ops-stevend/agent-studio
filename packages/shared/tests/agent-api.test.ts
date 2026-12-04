import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createDefaultRuntimeCatalog } from '../../runtimes/src/index.js';
import { createDefaultToolCatalog } from '../../tools/src/index.js';
import { makeAgent } from '../../domain/tests/fixtures.js';
import { validateJsonSchema } from '@swarm-studio/domain';
import {
  AgentCatalogSchema,
  AgentResourceSchema,
  createPortPresets,
  validateAgentConfiguration,
  validateRuntimeConfiguration,
  agentSchemaDiagnostics,
  CreateAgentRequestSchema,
} from '../../shared/src/agent-api.js';

const catalog = () =>
  AgentCatalogSchema.parse({
    runtimes: createDefaultRuntimeCatalog(),
    tools: createDefaultToolCatalog(),
    credentialReferences: [],
    workspaces: [],
    presets: createPortPresets(),
  });

describe('configuration metadata registries', () => {
  it('preserves nested legitimate JSON keys while parsing an agent API request', () => {
    const { publishedAt, ...base } = makeAgent();
    expect(publishedAt).toBeDefined();
    const custom = JSON.parse('{"__proto__":{"constructor":"retained"}}') as Record<string, never>;
    const body = {
      value: {
        ...base,
        state: 'draft',
        versionId: null,
        runtime: { ...base.runtime, config: { custom } },
        inputPorts: [
          {
            ...base.inputPorts[0]!,
            schema: { type: 'object', examples: [custom] },
            default: custom,
          },
        ],
      },
    };
    const parsed = CreateAgentRequestSchema.parse(body);
    expect(JSON.stringify(parsed.value.runtime.config.custom)).toBe(JSON.stringify(custom));
    expect(JSON.stringify(parsed.value.inputPorts[0]!.default)).toBe(JSON.stringify(custom));
    expect(JSON.stringify(parsed.value.inputPorts[0]!.schema)).toContain('__proto__');
  });
  it('reports known validation rules without submitted values', () => {
    const source = makeAgent();
    const duplicate = validateAgentConfiguration({
      ...source,
      inputPorts: [source.inputPorts[0], { ...source.inputPorts[0], id: 'second' }],
    });
    expect(duplicate).toContainEqual(expect.objectContaining({ message: 'Duplicate port name' }));
    const invalidSchema = validateAgentConfiguration({
      ...source,
      inputPorts: [
        { ...source.inputPorts[0], schema: { type: 'INVALID_SCHEMA_VALUE_DO_NOT_ECHO' } },
      ],
    });
    expect(invalidSchema).toContainEqual(
      expect.objectContaining({
        message: 'Schema cannot be compiled; check references and supported keywords',
      }),
    );
    expect(JSON.stringify(invalidSchema)).not.toContain('INVALID_SCHEMA_VALUE_DO_NOT_ECHO');
    for (const schema of [
      z.enum(['SECRET_ENUM_LITERAL']).safeParse('SECRET_SUBMITTED_VALUE'),
      z
        .string()
        .superRefine((_value, ctx) =>
          ctx.addIssue({ code: 'custom', message: 'SECRET_CUSTOM_MESSAGE' }),
        )
        .safeParse('SECRET_SUBMITTED_VALUE'),
      z.strictObject({}).safeParse({ SECRET_UNKNOWN_KEY: 'SECRET_SUBMITTED_VALUE' }),
    ]) {
      if (schema.success) throw new Error('Expected invalid fixture');
      expect(JSON.stringify(agentSchemaDiagnostics(schema.error))).not.toContain('SECRET_');
    }
  });
  it('declares configuration support separately from unavailable execution', () => {
    expect(catalog().runtimes).toHaveLength(2);
    expect(catalog().runtimes.find((runtime) => runtime.id === 'demo')).toMatchObject({
      executionAvailable: true,
      supports: { model: false, workspace: false, persistentSessions: false },
    });
    expect(catalog().runtimes[0]).toMatchObject({
      id: 'custom',
      executionAvailable: false,
      supports: { model: true, workspace: true, persistentSessions: true },
    });
    expect(catalog().tools).toEqual([]);
    expect(catalog().runtimes[0]).not.toHaveProperty('models');
    expect(catalog().runtimes[0]).not.toHaveProperty('reasoningSchema');
  });

  it('provides valid role-independent common port presets', () => {
    expect(createPortPresets().map((preset) => preset.id)).toEqual([
      'text',
      'markdown',
      'number',
      'boolean',
      'object',
      'array',
      'artifactref',
      'image',
      'emaildraft',
      'gitdiff',
      'custom',
    ]);
    for (const preset of createPortPresets()) expect(validateJsonSchema(preset.schema)).toEqual([]);
    const presets = createPortPresets();
    presets.pop();
    expect(createPortPresets()).toHaveLength(11);
  });

  it('validates registered config and supports advanced unregistered profiles', () => {
    const descriptor = {
      ...createDefaultRuntimeCatalog()[0]!,
      configSchema: {
        type: 'object',
        properties: { temperature: { type: 'number' } },
        additionalProperties: false,
      },
    };
    expect(
      validateRuntimeConfiguration(
        { runtimeId: 'custom', config: { temperature: 'bad' } },
        descriptor,
      )[0]?.code,
    ).toBe('runtime.config');
    expect(validateAgentConfiguration(makeAgent(), catalog())).toEqual([
      expect.objectContaining({ code: 'runtime.unregistered', severity: 'warning' }),
    ]);
    expect(
      validateRuntimeConfiguration({
        runtimeId: 'advanced-profile',
        model: 'user-model',
        config: { arbitrary: true },
      }),
    ).toEqual([]);
  });

  it('validates reasoning only against declared schemas', () => {
    const runtime = { runtimeId: 'custom', config: { reasoning: 'careful' } };
    const descriptor = createDefaultRuntimeCatalog()[0]!;
    expect(validateRuntimeConfiguration(runtime, descriptor)[0]?.code).toBe('runtime.reasoning');
    expect(
      validateRuntimeConfiguration(runtime, {
        ...descriptor,
        reasoningSchema: { type: 'string', enum: ['careful'] },
      }),
    ).toEqual([]);
  });

  it('reports secret material without echoing its value', () => {
    const diagnostics = validateRuntimeConfiguration({
      runtimeId: 'custom',
      config: { nested: [{ api_key: 'DO_NOT_ECHO_TEST_VALUE' }] },
    });
    expect(diagnostics[0]?.code).toBe('runtime.credential_material');
    expect(JSON.stringify(diagnostics)).not.toContain('DO_NOT_ECHO_TEST_VALUE');
    expect(
      validateRuntimeConfiguration({
        runtimeId: 'custom',
        credentialRef: 'opaque-reference',
        config: { tokenLimit: 100 },
      }),
    ).toEqual([]);
  });

  it('supports fixture tool grants and revocations with resource schema validation', () => {
    const available = catalog();
    available.tools.push({
      id: 'fixture-tool',
      version: '1',
      name: 'Test fixture only',
      description: 'No executor',
      executionAvailable: false,
      unavailableReason: 'Fixture only',
      resourcePermissionsSchema: {
        type: 'object',
        properties: { scope: { type: 'string' } },
        required: ['scope'],
        additionalProperties: false,
      },
    });
    const value = {
      ...makeAgent(),
      runtime: { runtimeId: 'custom' },
      tools: [
        {
          toolId: 'fixture-tool',
          version: '1',
          approval: 'always',
          resourcePermissions: { scope: 'test' },
        },
      ],
    };
    expect(validateAgentConfiguration(value, available)).toEqual([]);
    expect(validateAgentConfiguration({ ...value, tools: [] }, available)).toEqual([]);
    expect(
      validateAgentConfiguration(
        { ...value, tools: [{ ...value.tools[0], resourcePermissions: {} }] },
        available,
      )[0]?.code,
    ).toBe('tool.permissions');
    expect(validateAgentConfiguration(value, catalog())[0]).toMatchObject({
      code: 'tool.unregistered',
      severity: 'warning',
    });
  });

  it('parses resource wrappers with historical role and retry defaults', () => {
    const { roleDescription: _role, lifecycle: _lifecycle, ...value } = makeAgent();
    expect(_role).toBe('');
    expect(_lifecycle.retry.maxAttempts).toBe(1);
    const resource = AgentResourceSchema.parse({ value, revision: 0, archivedAt: null });
    expect(resource.value.roleDescription).toBe('');
    expect(resource.value.lifecycle.retry.maxAttempts).toBe(1);
  });
});
