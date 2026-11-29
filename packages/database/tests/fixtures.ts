import { DefinitionRepository } from '../src/definitions.js';
import { RuntimeRepository } from '../src/runtime.js';
import type { DatabaseContext } from '../src/connection.js';

export const timestamp = '2026-11-28T20:00:00.000Z';
export function seed(context: DatabaseContext) {
  const definitions = new DefinitionRepository(context);
  definitions.createAgent({
    id: 'worker',
    state: 'draft',
    name: 'Custom worker',
    systemInstructions: 'Perform a custom task.',
    runtime: { runtimeId: 'test-only' },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  definitions.publishAgent('worker', 0, 'worker-v1');
  definitions.createSwarm({
    id: 'team',
    state: 'draft',
    name: 'Custom team',
    agentNodes: [
      {
        kind: 'agent',
        id: 'node-a',
        definition: { definitionId: 'worker', versionId: 'worker-v1' },
      },
    ],
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  definitions.publishSwarm('team', 0, 'team-v1');
  const runtime = new RuntimeRepository(context);
  const run = runtime.createRun({
    id: 'run-a',
    swarm: { definitionId: 'team', versionId: 'team-v1' },
    agentVersions: [
      { nodeId: 'node-a', definition: { definitionId: 'worker', versionId: 'worker-v1' } },
    ],
    state: 'created',
    inputs: {},
    limits: {},
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const session = runtime.createSession({
    id: 'session-a',
    runId: run.id,
    nodeId: 'node-a',
    agentVersion: { definitionId: 'worker', versionId: 'worker-v1' },
    runtimeId: 'test-only',
    state: 'created',
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  return { definitions, runtime, run, session };
}
