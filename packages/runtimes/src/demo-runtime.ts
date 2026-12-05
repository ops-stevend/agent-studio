import { randomUUID } from 'node:crypto';
import type {
  RuntimeAdapter,
  RuntimeInvocation,
  RuntimeResult,
  RuntimeLifecycleContext,
  RuntimeManagedSession,
  RuntimeConfigurationValidation,
  RuntimeExecutionEvent,
} from '@swarm-studio/domain';
import { DemoRuntimeConfigSchema, DemoRuntimeMetadata } from './metadata.js';
import { RuntimeExecutionError } from '@swarm-studio/domain';
import type { z } from 'zod';
import type { RuntimeConfigurationSchema } from '@swarm-studio/domain/common';
import { assertRuntimeSession } from './registry.js';

function cancelled(): RuntimeExecutionError {
  return new RuntimeExecutionError('Simulated demo execution cancelled.', {
    code: 'demo.cancelled',
    retryable: false,
    outcome: 'known',
  });
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(cancelled());
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      reject(cancelled());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** Explicit simulation: no model, tools, network, file access or external effects. */
export class DeterministicDemoRuntime implements RuntimeAdapter {
  readonly id = 'demo';
  readonly kind = 'test_demo' as const;
  readonly replaySafety = 'safe' as const;

  readonly version = DemoRuntimeMetadata.version;
  readonly metadata = DemoRuntimeMetadata;
  private readonly executing = new Map<string, Set<AbortController>>();

  validateConfiguration(
    configuration: z.infer<typeof RuntimeConfigurationSchema>,
  ): RuntimeConfigurationValidation {
    const valid =
      configuration.runtimeId === this.id &&
      configuration.model === undefined &&
      configuration.workspaceId === null &&
      configuration.credentialRef === null &&
      DemoRuntimeConfigSchema.safeParse(configuration.config).success;
    return {
      valid,
      diagnostics: valid
        ? []
        : [
            {
              code: 'demo.configuration',
              severity: 'error',
              message:
                'The simulated demo accepts only its bounded configuration without model, workspace or credentials.',
            },
          ],
    };
  }

  async checkAvailability(context: RuntimeLifecycleContext) {
    if (context.signal.aborted) throw cancelled();
    return { available: true, diagnostics: [] };
  }

  async checkAuthentication(context: RuntimeLifecycleContext) {
    if (context.signal.aborted) throw cancelled();
    return { status: 'not_required' as const, diagnostics: [] };
  }

  async createSession(context: RuntimeLifecycleContext): Promise<RuntimeManagedSession> {
    if (context.signal.aborted) throw cancelled();
    if (!this.validateConfiguration(context.agent.runtime).valid)
      throw new RuntimeExecutionError('Invalid simulated demo configuration.', {
        code: 'demo.configuration',
        retryable: false,
        outcome: 'known',
      });
    return {
      runId: context.runId,
      sessionId: context.sessionId,
      runtimeId: this.id,
      adapterVersion: this.version,
      externalId: `demo-${randomUUID()}`,
      status: 'active',
    };
  }

  async disposeSession(
    context: RuntimeLifecycleContext,
    session: RuntimeManagedSession,
  ): Promise<void> {
    assertRuntimeSession(this, context, session);
    await this.cancel(context, session);
  }

  async cancel(context: RuntimeLifecycleContext, session: RuntimeManagedSession): Promise<void> {
    assertRuntimeSession(this, context, session);
    for (const controller of this.executing.get(session.externalId) ?? []) controller.abort();
  }

  async *executeStream(input: RuntimeInvocation): AsyncIterable<RuntimeExecutionEvent> {
    if (input.signal.aborted) throw cancelled();
    assertRuntimeSession(this, input, input.managedSession);
    // Streams are informational; configured actions appear only in the final result.
    yield {
      type: 'diagnostic',
      diagnostic: {
        code: 'demo.simulated',
        severity: 'info',
        message: 'Deterministic simulated execution; no external effects.',
      },
    };
    yield { type: 'result', result: await this.execute(input) };
  }

  async execute(input: RuntimeInvocation): Promise<RuntimeResult> {
    assertRuntimeSession(this, input, input.managedSession);
    if (!this.validateConfiguration(input.agent.runtime).valid)
      throw new RuntimeExecutionError('Invalid simulated demo configuration.', {
        code: 'demo.configuration',
        retryable: false,
        outcome: 'known',
      });
    const controller = new AbortController();
    const controllers =
      this.executing.get(input.managedSession.externalId) ?? new Set<AbortController>();
    controllers.add(controller);
    this.executing.set(input.managedSession.externalId, controllers);
    try {
      return await this.executeTurn({
        ...input,
        signal: AbortSignal.any([input.signal, controller.signal]),
      });
    } finally {
      controllers.delete(controller);
      if (!controllers.size) this.executing.delete(input.managedSession.externalId);
    }
  }

  private async executeTurn(input: RuntimeInvocation): Promise<RuntimeResult> {
    if (input.signal.aborted) throw cancelled();
    const parsed = DemoRuntimeConfigSchema.safeParse(input.agent.runtime.config);
    if (
      !parsed.success ||
      !Number.isSafeInteger(input.turnIndex) ||
      input.turnIndex < 1 ||
      !Number.isSafeInteger(input.attempt) ||
      input.attempt < 1
    ) {
      throw new RuntimeExecutionError('Invalid simulated demo configuration or turn coordinates.', {
        code: 'demo.configuration',
        retryable: false,
        outcome: 'known',
      });
    }
    const config = parsed.data;
    // Selection uses the durable session turn index, never a process-local counter.
    // Missing step fields inherit the base configuration; the final step repeats.
    const step = config.steps?.[Math.min(input.turnIndex - 1, config.steps.length - 1)];
    const selected = { ...config, ...step };
    if (selected.delayMs) await delay(selected.delayMs, input.signal);
    if (input.signal.aborted) throw cancelled();
    if (input.attempt <= (selected.failuresBeforeSuccess ?? 0)) {
      const outcome = selected.failureOutcome ?? 'known';
      throw new RuntimeExecutionError('Simulated demo failure; no external effect occurred.', {
        code: outcome === 'known' ? 'demo.safe_failure' : 'demo.uncertain_failure',
        retryable: outcome === 'known',
        outcome,
      });
    }
    // The schema parses and losslessly clones every JSON payload on each invocation.
    return {
      outputs: selected.outputs ?? {},
      messages: selected.messages ?? [],
      completion: selected.completion ?? 'completed',
      ...(selected.actions === undefined ? {} : { actions: selected.actions }),
    };
  }
}
