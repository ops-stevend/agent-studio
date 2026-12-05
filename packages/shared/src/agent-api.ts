import { z } from 'zod';
import {
  AgentDefinitionSchema,
  DraftAgentDefinitionSchema,
  PublishedAgentDefinitionSchema,
  IdSchema,
  JsonSchemaSchema,
  RuntimeConfigurationSchema,
  UtcTimestampSchema,
  checkJsonBounds,
  validateJsonSchema,
  validatePayload,
} from '@swarm-studio/domain';
import { RuntimeDescriptorSchema, type RuntimeDescriptor } from '@swarm-studio/runtimes/metadata';
import { ToolDescriptorSchema } from '@swarm-studio/tools';

const RevisionSchema = z.number().int().nonnegative();
export const AgentResourceSchema = z.strictObject({
  value: AgentDefinitionSchema,
  revision: RevisionSchema,
  archivedAt: UtcTimestampSchema.nullable(),
});
export const AgentListResponseSchema = z.strictObject({
  items: z.array(AgentResourceSchema),
  nextCursor: z.string().nullable(),
});
export const AgentVersionsResponseSchema = z.strictObject({
  items: z.array(PublishedAgentDefinitionSchema),
  nextCursor: z.string().nullable(),
});
export const PortPresetSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1),
  schema: JsonSchemaSchema,
  semanticType: z.string().min(1).optional(),
});
export const AgentCatalogSchema = z.strictObject({
  runtimes: z.array(RuntimeDescriptorSchema),
  tools: z.array(ToolDescriptorSchema),
  credentialReferences: z.array(
    z.strictObject({ id: IdSchema, provider: z.string().min(1), label: z.string().min(1) }),
  ),
  workspaces: z.array(z.strictObject({ id: IdSchema, name: z.string().min(1) })),
  presets: z.array(PortPresetSchema),
});
export const CreateAgentRequestSchema = z.strictObject({ value: DraftAgentDefinitionSchema });
export const ValidateAgentRequestSchema = z.strictObject({ value: z.unknown() });
export const UpdateAgentRequestSchema = z.strictObject({
  value: DraftAgentDefinitionSchema,
  expectedRevision: RevisionSchema,
});
export const RevisionRequestSchema = z.strictObject({ expectedRevision: RevisionSchema });
export const DraftFromVersionRequestSchema = z.strictObject({
  versionId: IdSchema,
  expectedRevision: RevisionSchema,
});
export const AgentImportRequestSchema = z.strictObject({ serialized: z.string().max(4_194_304) });
export const ValidatePortRequestSchema = z.strictObject({
  port: z.unknown(),
  example: z.unknown().optional(),
});
export const DraftFromVersionSchema = DraftFromVersionRequestSchema;
export const AgentImportSchema = AgentImportRequestSchema;
export const AgentCatalogResponseSchema = AgentCatalogSchema;
export const AgentDiagnosticSchema = z.strictObject({
  severity: z.enum(['error', 'warning']),
  code: z.string(),
  path: z.string(),
  message: z.string(),
});
export const AgentValidationResponseSchema = z.strictObject({
  valid: z.boolean(),
  diagnostics: z.array(AgentDiagnosticSchema),
});
export type AgentResource = z.infer<typeof AgentResourceSchema>;
export type AgentListResponse = z.infer<typeof AgentListResponseSchema>;
export type AgentVersionsResponse = z.infer<typeof AgentVersionsResponseSchema>;
export type AgentCatalog = z.infer<typeof AgentCatalogSchema>;
export type AgentDiagnostic = z.infer<typeof AgentDiagnosticSchema>;
export type AgentValidationResponse = z.infer<typeof AgentValidationResponseSchema>;
export type PortPreset = z.infer<typeof PortPresetSchema>;

/** Fresh metadata values: these presets describe data and confer no tool capabilities. */
export function createPortPresets(): PortPreset[] {
  return [
    { id: 'text', name: 'Text', schema: { type: 'string' } },
    { id: 'markdown', name: 'Markdown', schema: { type: 'string' }, semanticType: 'markdown' },
    { id: 'number', name: 'Number', schema: { type: 'number' } },
    { id: 'boolean', name: 'Boolean', schema: { type: 'boolean' } },
    { id: 'object', name: 'Object', schema: { type: 'object' } },
    { id: 'array', name: 'Array', schema: { type: 'array', items: {} } },
    {
      id: 'artifactref',
      name: 'Artifact reference',
      semanticType: 'artifact_reference',
      schema: {
        type: 'object',
        properties: {
          artifactId: { type: 'string' },
          mimeType: { type: 'string' },
          checksum: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        },
        required: ['artifactId', 'mimeType', 'checksum'],
        additionalProperties: false,
      },
    },
    {
      id: 'image',
      name: 'Image reference',
      semanticType: 'image',
      schema: {
        type: 'object',
        properties: {
          artifactId: { type: 'string' },
          mimeType: { type: 'string', pattern: '^image/' },
          checksum: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        },
        required: ['artifactId', 'mimeType', 'checksum'],
        additionalProperties: false,
      },
    },
    {
      id: 'emaildraft',
      name: 'Email draft',
      semanticType: 'email_draft',
      schema: {
        type: 'object',
        properties: {
          to: { type: 'array', items: { type: 'string', format: 'email' } },
          subject: { type: 'string' },
          body: { type: 'string' },
        },
        required: ['to', 'subject', 'body'],
        additionalProperties: false,
      },
    },
    { id: 'gitdiff', name: 'Git diff', semanticType: 'git_diff', schema: { type: 'string' } },
    { id: 'custom', name: 'Custom JSON Schema', schema: {} },
  ];
}

const pointer = (parts: readonly PropertyKey[]): string =>
  parts.map((part) => `/${String(part).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');
const issue = (
  code: string,
  path: string,
  message: string,
  severity: 'error' | 'warning' = 'error',
): AgentDiagnostic => ({ code, path, message, severity });
function customMessage(message: string): string {
  for (const label of ['port name', 'port identifier', 'tool grant'])
    if (message.startsWith(`Duplicate ${label}:`)) return `Duplicate ${label}`;
  const known = [
    'Only input ports can have defaults',
    'Expected input port',
    'Expected output port',
    'Maximum delay must be at least the initial delay',
    'Asynchronous JSON Schema extensions are not supported',
    'Only JSON Schema draft 2020-12 is supported',
    'Only document-local schema references are allowed',
    'Schema cannot be compiled; check references and supported keywords',
    'A JSON Schema must be a Boolean or a JSON object',
    'Prototype-named schema map entries are unsupported; use a pattern or additional-properties contract',
  ];
  return known.includes(message)
    ? message
    : 'Value does not match its schema or configuration constraint';
}
// Zod error messages can include enum literals or unknown field names supplied by the caller.
// Keep configuration diagnostics value-free; the path still identifies the failing field.
export const agentSchemaDiagnostics = (error: z.ZodError): AgentDiagnostic[] =>
  error.issues.map((entry) =>
    entry.code === 'custom' && entry.params?.kind === 'credential_material'
      ? issue(
          'runtime.credential_material',
          pointer(entry.path),
          'Use a credential reference instead of inline credential material',
        )
      : issue(
          'configuration.invalid',
          pointer(entry.path),
          entry.code === 'custom' ? customMessage(entry.message) : 'Invalid configuration field',
        ),
  );

export function validateRuntimeConfiguration(
  runtime: unknown,
  descriptor?: RuntimeDescriptor,
): AgentDiagnostic[] {
  const bounds = checkJsonBounds(runtime);
  if (bounds.length) return bounds;
  const parsed = RuntimeConfigurationSchema.safeParse(runtime);
  if (!parsed.success) return agentSchemaDiagnostics(parsed.error);
  if (!descriptor) return [];
  const issues: AgentDiagnostic[] = [];
  const schemaErrors = validateJsonSchema(descriptor.configSchema);
  if (schemaErrors.length)
    return [issue('runtime.schema', '/config', 'Runtime configuration schema is invalid')];
  issues.push(
    ...validatePayload(descriptor.configSchema, parsed.data.config).map((entry) =>
      issue(
        'runtime.config',
        `/config${entry.path}`,
        'Runtime configuration does not match its registered schema',
      ),
    ),
  );
  if (!descriptor.supports.model && parsed.data.model !== undefined)
    issues.push(
      issue('runtime.model', '/model', 'This configuration profile does not declare a model field'),
    );
  if (!descriptor.supports.workspace && parsed.data.workspaceId !== null)
    issues.push(
      issue(
        'runtime.workspace',
        '/workspaceId',
        'This configuration profile does not declare a workspace field',
      ),
    );
  const reasoning = parsed.data.config.reasoning;
  if (reasoning !== undefined) {
    if (descriptor.reasoningSchema === undefined)
      issues.push(
        issue(
          'runtime.reasoning',
          '/config/reasoning',
          'This profile does not declare a reasoning configuration schema',
        ),
      );
    else
      issues.push(
        ...validatePayload(descriptor.reasoningSchema, reasoning).map((entry) =>
          issue(
            'runtime.reasoning',
            `/config/reasoning${entry.path}`,
            'Reasoning configuration does not match its registered schema',
          ),
        ),
      );
  }
  return issues;
}

export function validateAgentConfiguration(
  agent: unknown,
  catalog?: AgentCatalog,
): AgentDiagnostic[] {
  const bounds = checkJsonBounds(agent, 4_194_304);
  if (bounds.length) return bounds;
  const parsed = AgentDefinitionSchema.safeParse(agent);
  if (!parsed.success) return agentSchemaDiagnostics(parsed.error);
  const value = parsed.data;
  const runtime = catalog?.runtimes.find((entry) => entry.id === value.runtime.runtimeId);
  const diagnostics = validateRuntimeConfiguration(value.runtime, runtime).map((entry) => ({
    ...entry,
    path: `/runtime${entry.path}`,
  }));
  if (!catalog) return diagnostics;
  if (!runtime)
    diagnostics.push(
      issue(
        'runtime.unregistered',
        '/runtime/runtimeId',
        'Runtime is unregistered; advanced configuration is preserved',
        'warning',
      ),
    );
  if (runtime && value.memory.mode === 'session' && !runtime.supports.persistentSessions)
    diagnostics.push(
      issue(
        'runtime.session',
        '/memory/mode',
        'This configuration profile does not declare persistent sessions',
      ),
    );
  if (
    value.runtime.credentialRef !== null &&
    !catalog.credentialReferences.some((entry) => entry.id === value.runtime.credentialRef)
  )
    diagnostics.push(
      issue(
        'runtime.credential_reference',
        '/runtime/credentialRef',
        'Credential reference is unavailable',
        'warning',
      ),
    );
  if (
    value.runtime.workspaceId !== null &&
    !catalog.workspaces.some((entry) => entry.id === value.runtime.workspaceId)
  )
    diagnostics.push(
      issue(
        'runtime.workspace_reference',
        '/runtime/workspaceId',
        'Workspace reference is unavailable',
        'warning',
      ),
    );
  value.tools.forEach((grant, index) => {
    const tool = catalog.tools.find(
      (entry) => entry.id === grant.toolId && entry.version === grant.version,
    );
    if (!tool)
      diagnostics.push(
        issue(
          'tool.unregistered',
          `/tools/${index}`,
          'Tool grant does not match a registered tool version',
          'warning',
        ),
      );
    else
      diagnostics.push(
        ...validatePayload(tool.resourcePermissionsSchema, grant.resourcePermissions).map((entry) =>
          issue(
            'tool.permissions',
            `/tools/${index}/resourcePermissions${entry.path}`,
            'Resource permissions do not match the registered schema',
          ),
        ),
      );
  });
  return diagnostics;
}
