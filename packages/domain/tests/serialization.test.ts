import { describe, expect, it } from 'vitest';

import { AgentInstanceOverridesSchema } from '../src/definitions.js';
import {
  createRunSnapshot,
  deserializeEntity,
  deserializeRunSnapshot,
  serializeEntity,
  serializeRunSnapshot,
} from '../src/serialization.js';
import { makeAgent, makeSwarm } from './fixtures.js';

describe('versioned domain serialization', () => {
  it('rejects default-expanded entities that would exceed deserialization bounds', () => {
    const agent = makeAgent();
    const inputPorts = Array.from({ length: 2500 }, (_, index) => ({
      id: `p${index}`,
      name: `P${index}`,
      direction: 'input',
      schema: true,
    }));
    expect(() => serializeEntity('agent_definition', { ...agent, inputPorts })).toThrow(
      'Expected finite plain JSON',
    );
  });
  it.each(['engineering', 'research', 'email'])(
    'round-trips a custom %s agent using the same abstraction',
    (role) => {
      const agent = makeAgent(role);
      expect(
        deserializeEntity('agent_definition', serializeEntity('agent_definition', agent)),
      ).toEqual(agent);
    },
  );

  it('rejects unsupported formats, versions, kinds, unknown envelope fields, and malformed entities', () => {
    const serialized = JSON.parse(serializeEntity('agent_definition', makeAgent()));
    expect(() =>
      deserializeEntity('agent_definition', JSON.stringify({ ...serialized, formatVersion: 2 })),
    ).toThrow();
    expect(() => deserializeEntity('swarm_definition', JSON.stringify(serialized))).toThrow(
      'Expected entity kind',
    );
    expect(() =>
      deserializeEntity('agent_definition', JSON.stringify({ ...serialized, extra: true })),
    ).toThrow();
    expect(() => serializeEntity('agent_definition', { ...makeAgent(), runtime: {} })).toThrow();
    expect(() => serializeEntity('agent_definition', new Date())).toThrow();
  });
});

describe('immutable published execution snapshots', () => {
  it('deep-copies and freezes published versions and restores immutability on deserialization', () => {
    const agent = makeAgent();
    const swarm = makeSwarm();
    const snapshot = createRunSnapshot(swarm, [agent]);
    agent.name = 'Changed source';
    agent.runtime.config.flag = true;
    swarm.agentNodes[0]!.overrides.name = 'Changed instance';
    expect(snapshot.agents[0]!.name).toBe('custom');
    expect(snapshot.agents[0]!.runtime.config.flag).toBeUndefined();
    expect(snapshot.swarm.agentNodes[0]!.overrides.name).toBeUndefined();
    expect(Object.isFrozen(snapshot.agents[0]!.runtime.config)).toBe(true);
    expect(Reflect.set(snapshot.agents[0]!, 'name', 'Mutation')).toBe(false);
    const restored = deserializeRunSnapshot(serializeRunSnapshot(snapshot));
    expect(restored).toEqual(snapshot);
    expect(Object.isFrozen(restored.swarm.agentNodes)).toBe(true);
  });

  it('requires exact published version references without missing, duplicate, or unrelated agents', () => {
    const swarm = makeSwarm();
    expect(() => createRunSnapshot(swarm, [])).toThrow('Missing published');
    expect(() => createRunSnapshot(swarm, [makeAgent(), makeAgent()])).toThrow('Duplicate');
    expect(() => createRunSnapshot(swarm, [makeAgent(), makeAgent('unrelated')])).toThrow(
      'unrelated',
    );
    expect(() => createRunSnapshot(swarm, [{ ...makeAgent(), versionId: 'different' }])).toThrow(
      'Missing published',
    );
    const draft: Record<string, unknown> = makeAgent();
    delete draft.versionId;
    delete draft.publishedAt;
    expect(() => createRunSnapshot(swarm, [{ ...draft, state: 'draft' }])).toThrow();
  });

  it('limits overrides to reduced budgets and valid known input defaults', () => {
    const swarm = makeSwarm();
    const node = swarm.agentNodes[0]!;
    node.overrides.limits = { maxTurns: 1 };
    node.overrides.inputDefaults.objective = 'Custom objective';
    expect(createRunSnapshot(swarm, [makeAgent()]).swarm.agentNodes[0]!.overrides.limits).toEqual({
      maxTurns: 1,
    });
    node.overrides.limits = { maxTurns: 1000 };
    expect(() => createRunSnapshot(swarm, [makeAgent()])).toThrow('Cannot increase');
    node.overrides.limits = {};
    node.overrides.inputDefaults.objective = false;
    expect(() => createRunSnapshot(swarm, [makeAgent()])).toThrow('Invalid input default');
    node.overrides.inputDefaults = { unknown: 'value' };
    expect(() => createRunSnapshot(swarm, [makeAgent()])).toThrow('Invalid input default');
    expect(AgentInstanceOverridesSchema.parse({ limits: { maxTurns: 1 } }).limits).toEqual({
      maxTurns: 1,
    });
  });
});
