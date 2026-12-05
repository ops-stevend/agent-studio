import {
  RuntimeMetadataSchema,
  RuntimeManagedSessionSchema,
  RuntimeConfigurationSchema,
  RuntimeExecutionError,
  validatePayload,
  validateJsonSchema,
  type RuntimeAdapter,
  type RuntimeConfigurationValidation,
  type RuntimeLifecycleContext,
  type RuntimeManagedSession,
} from '@swarm-studio/domain';
import {
  createDefaultRuntimeCatalog,
  RuntimeDescriptorSchema,
  type RuntimeDescriptor,
} from './metadata.js';

const requiredMethods = [
  'validateConfiguration',
  'checkAvailability',
  'checkAuthentication',
  'createSession',
  'disposeSession',
  'execute',
] as const;
const optionalMethods = {
  persistentSessions: 'resumeSession',
  streaming: 'executeStream',
  cancellation: 'cancel',
  usage: 'getUsage',
} as const;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Identity, capabilities and method references stay stable for the lifetime of registration. */
function pinMetadata(adapter: RuntimeAdapter, parsed: RuntimeAdapter['metadata']): void {
  const existing = Object.getOwnPropertyDescriptor(adapter, 'metadata');
  const metadata =
    existing?.configurable === false && existing.writable === false ? adapter.metadata : parsed;
  Object.defineProperty(adapter, 'metadata', {
    value: deepFreeze(metadata),
    enumerable: true,
    writable: false,
    configurable: false,
  });
  for (const field of ['id', 'version', 'kind', 'replaySafety'] as const)
    Object.defineProperty(adapter, field, {
      value: adapter[field],
      enumerable: true,
      writable: false,
      configurable: false,
    });
  // Capture inherited methods as own properties as well. Undefined optional
  // operations are pinned so later prototype changes cannot add a capability.
  for (const method of [...requiredMethods, ...Object.values(optionalMethods)])
    Object.defineProperty(adapter, method, {
      value: adapter[method],
      enumerable: false,
      writable: false,
      configurable: false,
    });
}

/** Backend registry: registering metadata alone never creates an executable adapter. */
export class RuntimeRegistry {
  private readonly adapters = new Map<string, RuntimeAdapter>();

  constructor(adapters: readonly RuntimeAdapter[] = []) {
    for (const adapter of adapters) this.register(adapter);
  }

  register(adapter: RuntimeAdapter): void {
    const metadata = RuntimeMetadataSchema.parse(adapter.metadata);
    if (!metadata.version.trim()) throw new Error('Runtime version is empty.');
    if (metadata.id === 'custom')
      throw new Error('The custom profile is reserved for configuration.');
    if (this.adapters.has(metadata.id)) throw new Error('Runtime ID is already registered.');
    if (
      metadata.id !== adapter.id ||
      metadata.version !== adapter.version ||
      metadata.kind !== adapter.kind ||
      metadata.replaySafety !== adapter.replaySafety
    )
      throw new Error('Runtime identity and metadata disagree.');
    // Compiles the schema as well as checking its bounded declaration shape.
    if (validateJsonSchema(metadata.configurationSchema).length)
      throw new Error('Runtime configuration schema is invalid.');
    if (
      metadata.reasoningSchema !== undefined &&
      validateJsonSchema(metadata.reasoningSchema).length
    )
      throw new Error('Runtime reasoning schema is invalid.');
    for (const method of requiredMethods)
      if (typeof adapter[method] !== 'function')
        throw new Error(`Missing runtime method: ${method}`);
    for (const [capability, method] of Object.entries(optionalMethods) as [
      keyof typeof optionalMethods,
      (typeof optionalMethods)[keyof typeof optionalMethods],
    ][]) {
      if (
        (adapter[method] !== undefined && typeof adapter[method] !== 'function') ||
        metadata.capabilities[capability] !== (typeof adapter[method] === 'function')
      )
        throw new Error(`Runtime capability and method disagree: ${capability}`);
    }
    pinMetadata(adapter, metadata);
    this.adapters.set(metadata.id, adapter);
  }

  get(id: string): RuntimeAdapter | undefined {
    return this.adapters.get(id);
  }
  list(): RuntimeAdapter[] {
    return [...this.adapters.values()];
  }

  catalog(): RuntimeDescriptor[] {
    const custom = createDefaultRuntimeCatalog()[0];
    if (!custom) throw new Error('Missing custom runtime profile.');
    return [
      custom,
      ...this.list().map((adapter) =>
        RuntimeDescriptorSchema.parse({
          id: adapter.metadata.id,
          adapterVersion: adapter.metadata.version,
          name: adapter.metadata.label,
          description: adapter.metadata.description,
          executionAvailable: true,
          configSchema: adapter.metadata.configurationSchema,
          capabilities: adapter.metadata.capabilities,
          ...(adapter.metadata.reasoningSchema === undefined
            ? {}
            : { reasoningSchema: adapter.metadata.reasoningSchema }),
          supports: {
            model: adapter.metadata.capabilities.model,
            workspace: adapter.metadata.capabilities.workspace,
            persistentSessions: adapter.metadata.capabilities.persistentSessions,
          },
        }),
      ),
    ];
  }

  validateConfiguration(id: string, configuration: unknown): RuntimeConfigurationValidation {
    const adapter = this.get(id);
    const parsed = RuntimeConfigurationSchema.safeParse(configuration);
    if (!adapter || !parsed.success || parsed.data.runtimeId !== id)
      return {
        valid: false,
        diagnostics: [
          {
            code: 'runtime.configuration',
            severity: 'error',
            message: 'Runtime configuration or registration is invalid.',
          },
        ],
      };
    if (
      (!adapter.metadata.capabilities.model && parsed.data.model !== undefined) ||
      (!adapter.metadata.capabilities.workspace && parsed.data.workspaceId !== null)
    )
      return {
        valid: false,
        diagnostics: [
          {
            code: 'runtime.unsupported',
            severity: 'error',
            message: 'The registered adapter does not support the requested model or workspace.',
          },
        ],
      };
    const schemaErrors = validatePayload(adapter.metadata.configurationSchema, parsed.data.config);
    if (schemaErrors.length)
      return {
        valid: false,
        diagnostics: [
          {
            code: 'runtime.configuration',
            severity: 'error',
            message: 'Configuration does not satisfy the registered schema.',
          },
        ],
      };
    return adapter.validateConfiguration(parsed.data);
  }
}

/** Check ownership before any provider operation; an expired reference is never replaced silently. */
export function assertRuntimeSession(
  adapter: RuntimeAdapter,
  context: RuntimeLifecycleContext,
  session: Readonly<RuntimeManagedSession>,
): void {
  if (
    !RuntimeManagedSessionSchema.safeParse(session).success ||
    session.runId !== context.runId ||
    session.sessionId !== context.sessionId ||
    session.runtimeId !== adapter.id ||
    session.adapterVersion !== adapter.version ||
    context.agent.runtime.runtimeId !== adapter.id ||
    session.status !== 'active' ||
    !session.externalId.trim()
  )
    throw new RuntimeExecutionError(
      'Runtime session is invalid or does not belong to this invocation.',
      {
        code: 'runtime.invalid_session',
        category: 'session_invalid',
        retryable: false,
        outcome: 'known',
      },
    );
}
