import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseContext } from '../src/connection.js';
import { DefinitionRepository } from '../src/definitions.js';
import { ConflictError, NotFoundError } from '../src/errors.js';

const timestamp = '2026-11-28T20:00:00.000Z';
function agent(id = 'worker') {
  return {
    id,
    state: 'draft',
    name: id,
    systemInstructions: 'Perform the configured task.',
    runtime: { runtimeId: 'test-only', config: {} },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  };
}
function swarm(id = 'team', versionId = 'worker-v1') {
  return {
    id,
    state: 'draft',
    name: id,
    agentNodes: [
      { id: 'node-a', kind: 'agent', definition: { definitionId: 'worker', versionId } },
    ],
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  };
}

describe('definition persistence and immutable history', () => {
  let directory: string;
  let path: string;
  let context: DatabaseContext;
  let repository: DefinitionRepository;
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'swarm-definitions-'));
    path = join(directory, 'test.sqlite');
    context = openDatabase(path);
    repository = new DefinitionRepository(context);
  });
  afterEach(() => {
    context.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it('survives close and reopen with complete draft and published configuration', () => {
    repository.createAgent(agent());
    const published = repository.publishAgent('worker', 0, 'worker-v1');
    repository.createSwarm(swarm());
    repository.publishSwarm('team', 0, 'team-v1');
    repository.editPublishedAgent('worker', 'worker-v1', 1);
    context.close();
    context = openDatabase(path);
    repository = new DefinitionRepository(context);
    expect(repository.getAgentVersion('worker', 'worker-v1')).toEqual(published);
    expect(repository.getAgent('worker')).toMatchObject({
      state: 'draft',
      revision: 2,
      versionId: null,
    });
    expect(repository.getSwarmVersion('team', 'team-v1').agentNodes[0]?.definition.versionId).toBe(
      'worker-v1',
    );
    expect(context.sqlite.prepare('SELECT COUNT(*) AS count FROM swarm_nodes').get()).toEqual({
      count: 1,
    });
  });
  it('detects stale edits across separate connections', () => {
    const draft = repository.createAgent(agent());
    const other = openDatabase(path);
    try {
      const second = new DefinitionRepository(other);
      repository.updateAgent({ ...draft, name: 'Changed' }, 0);
      expect(() => second.updateAgent({ ...draft, name: 'Lost change' }, 0)).toThrow(ConflictError);
      expect(repository.getAgent('worker').name).toBe('Changed');
      expect(() => repository.publishAgent('worker', 0)).toThrow(ConflictError);
    } finally {
      other.close();
    }
  });
  it('preserves versions through edits, draft deletion and archive', () => {
    repository.createAgent(agent());
    const original = repository.publishAgent('worker', 0, 'worker-v1');
    const draft = repository.editPublishedAgent('worker', 'worker-v1', 1);
    repository.updateAgent({ ...draft, name: 'New name' }, 2);
    repository.publishAgent('worker', 3, 'worker-v2');
    repository.editPublishedAgent('worker', 'worker-v2', 4);
    repository.deleteAgentDraft('worker', 5);
    repository.archiveAgent('worker', 6);
    expect(() => repository.getAgent('worker')).toThrow(NotFoundError);
    expect(repository.getAgent('worker', true).name).toBe('New name');
    expect(repository.getAgentVersion('worker', 'worker-v1')).toEqual(original);
    expect(repository.listAgentVersions('worker').items).toHaveLength(2);
    expect(Object.isFrozen(original.runtime.config)).toBe(true);
    expect(() =>
      context.sqlite
        .prepare("UPDATE agent_versions SET value = '{}' WHERE definition_id = 'worker'")
        .run(),
    ).toThrow();
    expect(() =>
      context.sqlite.prepare("DELETE FROM agent_versions WHERE definition_id = 'worker'").run(),
    ).toThrow();
    expect(() =>
      context.sqlite
        .prepare(
          "INSERT OR REPLACE INTO agent_versions SELECT * FROM agent_versions WHERE definition_id = 'worker'",
        )
        .run(),
    ).toThrow();
  });
  it('rolls back publication and revision changes for missing exact version references', () => {
    repository.createAgent(agent());
    repository.publishAgent('worker', 0, 'worker-v1');
    repository.createSwarm(swarm('invalid', 'missing-version'));
    expect(() => repository.publishSwarm('invalid', 0, 'invalid-v1')).toThrow();
    expect(repository.getSwarm('invalid')).toMatchObject({ state: 'draft', revision: 0 });
    expect(context.sqlite.prepare('SELECT COUNT(*) AS count FROM swarm_versions').get()).toEqual({
      count: 0,
    });
    expect(context.sqlite.prepare('SELECT COUNT(*) AS count FROM swarm_nodes').get()).toEqual({
      count: 0,
    });
  });
  it('stores data edges and conversation permissions separately as immutable records', () => {
    repository.createAgent(agent());
    repository.publishAgent('worker', 0, 'worker-v1');
    const value = swarm();
    repository.createSwarm({
      ...value,
      agentNodes: [...value.agentNodes, { ...value.agentNodes[0], id: 'node-b' }],
      dataConnections: [
        {
          id: 'data',
          source: { nodeId: 'node-a', portId: 'output' },
          target: { nodeId: 'node-b', portId: 'input' },
        },
      ],
      communicationChannels: [
        {
          id: 'conversation',
          senderId: 'node-b',
          recipientId: 'node-a',
          allowedMessageTypes: ['status_update'],
        },
      ],
    });
    repository.publishSwarm('team', 0, 'team-v1');
    expect(context.sqlite.prepare('SELECT COUNT(*) AS count FROM data_connections').get()).toEqual({
      count: 1,
    });
    expect(
      context.sqlite.prepare('SELECT COUNT(*) AS count FROM communication_channels').get(),
    ).toEqual({ count: 1 });
    expect(() =>
      context.sqlite.prepare("UPDATE swarm_nodes SET value = '{}' WHERE node_id = 'node-a'").run(),
    ).toThrow();
    expect(() => context.sqlite.prepare('DELETE FROM data_connections').run()).toThrow();
    expect(() => context.sqlite.prepare('DELETE FROM communication_channels').run()).toThrow();
  });
  it('rolls back earlier nodes when a later edge references a missing node', () => {
    repository.createAgent(agent());
    repository.publishAgent('worker', 0, 'worker-v1');
    repository.createSwarm({
      ...swarm(),
      dataConnections: [
        {
          id: 'bad',
          source: { nodeId: 'node-a', portId: 'output' },
          target: { nodeId: 'absent', portId: 'input' },
        },
      ],
    });
    expect(() => repository.publishSwarm('team', 0, 'team-v1')).toThrow();
    expect(context.sqlite.prepare('SELECT COUNT(*) AS count FROM swarm_nodes').get()).toEqual({
      count: 0,
    });
    expect(repository.getSwarm('team')).toMatchObject({ revision: 0, state: 'draft' });
  });
  it('keeps swarm history while editing, deleting drafts and archiving', () => {
    repository.createAgent(agent());
    repository.publishAgent('worker', 0, 'worker-v1');
    repository.createSwarm(swarm());
    const original = repository.publishSwarm('team', 0, 'team-v1');
    const draft = repository.editPublishedSwarm('team', 'team-v1', 1);
    const edited = repository.updateSwarm({ ...draft, name: 'Edited team' }, 2);
    expect(edited).toMatchObject({ revision: 3, state: 'draft' });
    expect(() => repository.publishSwarm('team', 3, 'team-v1')).toThrow(ConflictError);
    expect(repository.getSwarm('team')).toMatchObject({ revision: 3, state: 'draft' });
    repository.deleteSwarmDraft('team', 3);
    const replacement = repository.editPublishedSwarm('team', 'team-v1', 4);
    expect(replacement).toMatchObject({ revision: 5 });
    repository.archiveSwarm('team', 5);
    expect(repository.getSwarm('team', true)).toMatchObject({ revision: 6, state: 'draft' });
    expect(repository.listSwarms().items).toHaveLength(0);
    expect(repository.listSwarms({ includeArchived: true }).items).toHaveLength(1);
    expect(repository.getSwarmVersion('team', 'team-v1')).toEqual(original);
    expect(() => context.sqlite.prepare('DELETE FROM swarm_versions').run()).toThrow();
  });
  it('paginates without omissions and rejects invalid writes', () => {
    for (const id of ['a', 'b', 'c']) repository.createAgent(agent(id));
    const first = repository.listAgents({ limit: 2 });
    expect(first.items.map((value) => value.id)).toEqual(['a', 'b']);
    expect(
      repository.listAgents({ limit: 2, cursor: first.nextCursor! }).items.map((value) => value.id),
    ).toEqual(['c']);
    repository.publishAgent('a', 0, 'v1');
    repository.editPublishedAgent('a', 'v1', 1);
    repository.publishAgent('a', 2, 'v2');
    const versions = repository.listAgentVersions('a', { limit: 1 });
    expect(versions.items[0]?.versionId).toBe('v1');
    expect(
      repository.listAgentVersions('a', { cursor: versions.nextCursor! }).items[0]?.versionId,
    ).toBe('v2');
    expect(() => repository.createAgent({ ...agent('bad'), revision: 10 })).toThrow();
    expect(() => repository.createAgent(agent('a'))).toThrow(ConflictError);
    expect(() => repository.listAgents({ limit: 0 })).toThrow();
    expect(() =>
      repository.updateAgent(
        { ...agent('a'), state: 'published', versionId: 'x', publishedAt: timestamp },
        3,
      ),
    ).toThrow();
    expect(() => repository.editPublishedAgent('b', 'absent')).toThrow(ConflictError);
  });
});
