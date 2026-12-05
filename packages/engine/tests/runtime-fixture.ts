import { randomUUID } from 'node:crypto';
import type { RuntimeAdapter, RuntimeExecutor } from '@swarm-studio/domain';

/** Explicit test-only adaptation; production registration never upgrades bare executors. */
export function fixtureAdapter(executor: RuntimeExecutor): RuntimeAdapter {
  return {
    id: executor.id,
    version: '1.0.0-fixture',
    kind: executor.kind,
    replaySafety: executor.replaySafety,
    metadata: {
      id: executor.id,
      version: '1.0.0-fixture',
      label: 'Controlled test fixture',
      description: 'Deterministic tests only.',
      kind: executor.kind,
      replaySafety: executor.replaySafety,
      configurationSchema: { type: 'object', additionalProperties: true },
      capabilities: {
        model: true,
        workspace: false,
        persistentSessions: false,
        streaming: false,
        cancellation: false,
        usage: false,
        structuredOutputs: true,
        toolExecution: [],
      },
    },
    validateConfiguration: () => ({ valid: true, diagnostics: [] }),
    checkAvailability: async () => ({ available: true, diagnostics: [] }),
    checkAuthentication: async () => ({ status: 'not_required', diagnostics: [] }),
    createSession: async (context) => ({
      runId: context.runId,
      sessionId: context.sessionId,
      runtimeId: executor.id,
      adapterVersion: '1.0.0-fixture',
      externalId: randomUUID(),
      status: 'active',
    }),
    disposeSession: async () => undefined,
    execute: (input) => executor.execute(input),
  };
}
