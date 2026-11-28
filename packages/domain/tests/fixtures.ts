import {
  PublishedAgentDefinitionSchema,
  PublishedSwarmDefinitionSchema,
} from '../src/definitions.js';

export const timestamp = '2026-11-28T20:00:00.000Z';
export function makeAgent(id = 'custom') {
  return PublishedAgentDefinitionSchema.parse({
    id,
    versionId: `${id}-v1`,
    state: 'published',
    publishedAt: timestamp,
    name: id,
    systemInstructions: `Perform the user-configured ${id} task.`,
    runtime: { runtimeId: 'fixture-runtime', config: { purpose: 'domain-test-only' } },
    inputPorts: [
      { id: 'objective', name: 'Objective', direction: 'input', schema: { type: 'string' } },
    ],
    outputPorts: [
      { id: 'result', name: 'Result', direction: 'output', schema: { type: 'string' } },
    ],
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
}
export function makeSwarm() {
  return PublishedSwarmDefinitionSchema.parse({
    id: 'team',
    state: 'published',
    versionId: 'team-v1',
    publishedAt: timestamp,
    name: 'Custom team',
    agentNodes: [
      {
        kind: 'agent',
        id: 'worker',
        definition: { definitionId: 'custom', versionId: 'custom-v1' },
      },
    ],
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
}
