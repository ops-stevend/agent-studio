import {
  RuntimeExecutionError,
  RuntimeManagedSessionSchema,
  RuntimeExecutionEventSchema,
  validateRuntimeResult,
  RuntimeUsageSchema,
  checkJsonBounds,
  validatePayload,
  deepFreeze,
  type RuntimeAdapter,
  type RuntimeInvocation,
  type RuntimeManagedSession,
  type RuntimeResult,
  type JsonObject,
} from '@swarm-studio/domain';
import {
  ProviderSessionRepository,
  QueueRepository,
  type DatabaseContext,
  type JobLease,
  ConflictError,
} from '@swarm-studio/database';
import { assertRuntimeSession } from '@swarm-studio/runtimes/registry';
import { ActionRejected } from './collaboration-actions.js';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function invalidResult(error: unknown): ActionRejected {
  const issues =
    error !== null && typeof error === 'object' && 'issues' in error && Array.isArray(error.issues)
      ? error.issues
      : [];
  const paths = issues.map((issue: unknown) =>
    issue !== null && typeof issue === 'object' && 'path' in issue && Array.isArray(issue.path)
      ? issue.path
      : [],
  );
  const field = (name: string) =>
    paths.some((path) => path[0] === name || (path[0] === 'result' && path[1] === name));
  return new ActionRejected(
    field('messages') ? 'message.invalid' : field('actions') ? 'action.invalid' : 'result.invalid',
  );
}
/** Async provider work is outside transactions; every persisted observation/binding is fenced. */
export async function executeRuntimeTurn(options: {
  database: DatabaseContext;
  queue: QueueRepository;
  lease: JobLease;
  adapter: RuntimeAdapter;
  input: Omit<RuntimeInvocation, 'managedSession'>;
  now: () => string;
  event: (type: string, payload: JsonObject) => void;
  usage: (usage: import('@swarm-studio/domain').RuntimeUsage) => void;
}): Promise<RuntimeResult> {
  const { database, queue, lease, adapter, input, now } = options;
  const repository = new ProviderSessionRepository(database);
  const context = {
    runId: input.runId,
    sessionId: input.sessionId,
    agent: input.agent,
    signal: input.signal,
  };
  const persistent = input.agent.memory.mode === 'session';
  const fail = (
    code: string,
    category: NonNullable<ConstructorParameters<typeof RuntimeExecutionError>[1]['category']>,
    known = false,
  ): RuntimeExecutionError =>
    new RuntimeExecutionError('Runtime lifecycle or result validation failed.', {
      code,
      category,
      retryable: false,
      outcome: known || adapter.replaySafety === 'safe' ? 'known' : 'uncertain',
    });
  const live = () => {
    if (input.signal.aborted) throw fail('runtime.cancelled', 'cancelled');
  };
  const fenced = <T>(effect: () => T): T => {
    live();
    return queue.withLease(lease, now(), effect);
  };
  const emit = (type: string, payload: JsonObject) => fenced(() => options.event(type, payload));
  const binding = <T>(effect: () => T): T =>
    fenced(() => {
      try {
        return effect();
      } catch (error) {
        if (error instanceof ConflictError)
          throw fail('runtime.session_invalid', 'session_invalid');
        throw error;
      }
    });
  let managed: RuntimeManagedSession | undefined;
  const cancel = () => {
    if (managed && adapter.cancel) {
      try {
        void Promise.resolve(adapter.cancel(context, managed)).catch(() => undefined);
      } catch {
        /* A native cancellation failure must not escape the abort event dispatcher. */
      }
    }
  };
  input.signal.addEventListener('abort', cancel, { once: true });
  try {
    live();
    if (
      validatePayload(adapter.metadata.configurationSchema, input.agent.runtime.config).length ||
      adapter.validateConfiguration(input.agent.runtime).valid !== true
    )
      throw fail('runtime.configuration', 'unsupported', true);
    if (persistent && !adapter.metadata.capabilities.persistentSessions)
      throw fail('runtime.persistence_unsupported', 'unsupported', true);
    binding(() =>
      repository.pinVersion({
        runId: input.runId,
        sessionId: input.sessionId,
        runtimeId: adapter.id,
        adapterVersion: adapter.version,
        now: now(),
      }),
    );
    const availability = await adapter.checkAvailability(context);
    live();
    if (availability.available !== true) throw fail('runtime.unavailable', 'unsupported', true);
    const authentication = await adapter.checkAuthentication(context);
    live();
    if (!['not_required', 'authenticated'].includes(authentication.status))
      throw fail('runtime.authentication', 'authentication', true);
    const previous = repository.get(input.sessionId);
    if (previous) {
      if (previous.adapterVersion !== adapter.version)
        throw fail('runtime.session_invalid', 'session_invalid', true);
      const prior = RuntimeManagedSessionSchema.parse({
        runId: previous.runId,
        sessionId: previous.sessionId,
        runtimeId: previous.runtimeId,
        adapterVersion: previous.adapterVersion,
        externalId: previous.externalId,
        status: previous.status,
      });
      if (persistent) {
        if (prior.status !== 'active' || !adapter.resumeSession)
          throw fail('runtime.session_expired', 'session_invalid', true);
        managed = deepFreeze(
          RuntimeManagedSessionSchema.parse(await adapter.resumeSession(context, clone(prior))),
        );
        live();
        assertRuntimeSession(adapter, context, managed);
        if (managed.externalId !== prior.externalId)
          throw fail('runtime.session_invalid', 'session_invalid');
      } else if (prior.status === 'active') {
        await adapter.disposeSession(context, clone(prior));
        live();
        binding(() =>
          repository.setStatus({
            sessionId: input.sessionId,
            externalId: prior.externalId,
            status: 'closed',
            now: now(),
          }),
        );
      } else if (prior.status === 'unavailable')
        throw fail('runtime.session_invalid', 'session_invalid', true);
    }
    if (!managed) {
      const created = await adapter.createSession(context);
      live();
      managed = deepFreeze(RuntimeManagedSessionSchema.parse(created));
      assertRuntimeSession(adapter, context, managed);
      binding(() =>
        repository.bind({
          runId: input.runId,
          sessionId: input.sessionId,
          runtimeId: adapter.id,
          adapterVersion: adapter.version,
          externalId: managed!.externalId,
          now: now(),
        }),
      );
      emit('runtime.session_created', {
        runtimeId: adapter.id,
        adapterVersion: adapter.version,
        sessionId: input.sessionId,
      });
    } else
      emit('runtime.session_resumed', {
        runtimeId: adapter.id,
        adapterVersion: adapter.version,
        sessionId: input.sessionId,
      });
    const invocation: RuntimeInvocation = { ...input, managedSession: deepFreeze(clone(managed)) };
    let usageRecorded = false;
    const captureUsage = (candidate: unknown) => {
      const reportedUsage =
        candidate !== null && typeof candidate === 'object' && !Array.isArray(candidate)
          ? (candidate as RuntimeResult).usage
          : undefined;
      if (reportedUsage !== undefined) {
        const usage = RuntimeUsageSchema.safeParse(reportedUsage);
        if (!usage.success) throw new ActionRejected('result.invalid');
        if (
          !adapter.metadata.capabilities.usage &&
          Object.values(usage.data).some((metric) => metric.status !== 'unavailable')
        )
          throw new ActionRejected('result.usage_unsupported');
        if (!usageRecorded) {
          fenced(() => options.usage(usage.data));
          usageRecorded = true;
        }
      }
    };
    let result: RuntimeResult | undefined;
    if (adapter.metadata.capabilities.streaming && adapter.executeStream) {
      let bytes = 0,
        count = 0;
      for await (const candidate of adapter.executeStream(invocation)) {
        live();
        if (
          candidate === null ||
          typeof candidate !== 'object' ||
          Array.isArray(candidate) ||
          checkJsonBounds(candidate, 1_048_576).length
        )
          throw new ActionRejected('result.invalid');
        if (candidate.type === 'result') {
          if (
            result !== undefined ||
            Object.keys(candidate).some((key) => !['type', 'result'].includes(key))
          )
            throw new ActionRejected('result.invalid');
          captureUsage(candidate.result);
          result = candidate.result;
          bytes += Buffer.byteLength(JSON.stringify(candidate), 'utf8');
          if (++count > 1000 || bytes > 1_048_576)
            throw fail('runtime.context_limit', 'context_limit');
          continue;
        }
        const event = RuntimeExecutionEventSchema.safeParse(candidate);
        if (!event.success) throw invalidResult(event.error);
        bytes += Buffer.byteLength(JSON.stringify(candidate), 'utf8');
        if (++count > 1000 || bytes > 1_048_576)
          throw fail('runtime.context_limit', 'context_limit');
        if (result !== undefined) throw new ActionRejected('result.invalid');

        emit('runtime.stream', JSON.parse(JSON.stringify(event.data)) as JsonObject);
      }
      if (result === undefined) throw new ActionRejected('result.invalid');
    } else {
      result = await adapter.execute(invocation);
      live();
    }
    if (
      checkJsonBounds(result, 1_048_576).length ||
      result === null ||
      typeof result !== 'object' ||
      Array.isArray(result)
    )
      throw new ActionRejected('result.invalid');
    captureUsage(result);
    try {
      result = validateRuntimeResult(result);
    } catch (error) {
      throw invalidResult(error);
    }
    if (result.providerSessionId !== undefined && result.providerSessionId !== managed.externalId)
      throw new ActionRejected('result.session_mismatch');
    if (result.usage === undefined && adapter.getUsage) {
      result = {
        ...result,
        usage: RuntimeUsageSchema.parse(await adapter.getUsage(context, managed)),
      };
      live();
      fenced(() => options.usage(result!.usage!));
    }
    if (
      result.usage &&
      !adapter.metadata.capabilities.usage &&
      Object.values(result.usage).some((metric) => metric.status !== 'unavailable')
    )
      throw new ActionRejected('result.usage_unsupported');
    return { ...result, providerSessionId: managed.externalId };
  } catch (error) {
    if (
      error instanceof RuntimeExecutionError ||
      error instanceof ActionRejected ||
      error instanceof ConflictError
    )
      throw error;
    throw fail('runtime.provider', 'provider');
  } finally {
    input.signal.removeEventListener('abort', cancel);
    if (!persistent && managed && !input.signal.aborted) {
      try {
        await adapter.disposeSession(context, clone(managed));
        if (!input.signal.aborted)
          queue.withLease(lease, now(), () =>
            repository.setStatus({
              sessionId: input.sessionId,
              externalId: managed!.externalId,
              status: 'closed',
              now: now(),
            }),
          );
      } catch {
        // Keep the producing result, but never pretend the provider context closed.
        try {
          if (!input.signal.aborted)
            queue.withLease(lease, now(), () =>
              options.event('runtime.diagnostic', {
                code: 'runtime.session_disposal_failed',
                severity: 'warning',
                message:
                  'Provider context disposal could not be confirmed; the binding remains available for inspection.',
              }),
            );
        } catch {
          /* A stale worker cannot append diagnostics. */
        }
      }
    }
  }
}
