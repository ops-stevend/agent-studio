import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, DefinitionRepository } from '@swarm-studio/database';
import {
  parseEntity,
  deserializeEntity,
  DataConnectionSchema,
  type SwarmDefinition,
} from '@swarm-studio/domain';
import { SwarmResourceSchema, SwarmEditorResponseSchema } from '@swarm-studio/shared/swarm-api';
import { buildApp } from '../src/app.js';
import { parseEnvironment } from '../src/config.js';
import type { AgentCatalog } from '@swarm-studio/shared/agent-api';
import { createDefaultRuntimeCatalog } from '@swarm-studio/runtimes';

const timestamp = '2026-11-30T12:00:00.000Z';
const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
const directories: string[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});
async function setup(agentCatalog?: Partial<AgentCatalog>) {
  const directory = await mkdtemp(join(tmpdir(), 'swarm-canvas-api-'));
  directories.push(directory);
  const path = join(directory, 'state.sqlite');
  const database = openDatabase(path);
  const repo = new DefinitionRepository(database);
  repo.createAgent({
    id: 'worker',
    state: 'draft',
    name: 'Original worker',
    systemInstructions: 'Test fixture only.',
    runtime: { runtimeId: 'custom' },
    inputPorts: [
      { id: 'question', name: 'Question', direction: 'input', schema: { type: 'string' } },
    ],
    outputPorts: [
      { id: 'answer', name: 'Answer', direction: 'output', schema: { type: 'string' } },
    ],
    limits: { maxTurns: 10 },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
  repo.publishAgent('worker', 0, 'worker-v1');
  const app = await buildApp({
    database,
    config: parseEnvironment({ LOG_LEVEL: 'silent' }),
    ...(agentCatalog ? { agentCatalog } : {}),
  });
  apps.push(app);
  return { app, database, repo, path };
}
function swarm(count = 2): SwarmDefinition {
  const nodes = Array.from({ length: count }, (_, index) => ({
    kind: 'agent',
    id: `node-${index}`,
    definition: { definitionId: 'worker', versionId: 'worker-v1' },
    overrides: {
      name: `Independent ${index}`,
      inputDefaults: { question: `Question ${index}` },
      limits: { maxTurns: 5 },
    },
  }));
  return parseEntity('swarm_definition', {
    id: 'client-id',
    state: 'draft',
    name: 'Custom team',
    agentNodes: nodes,
    canvas: {
      nodes: Object.fromEntries(
        nodes.map((node, index) => [node.id, { x: index * 25, y: index * 40 }]),
      ),
      viewport: { x: 12, y: 34, zoom: 0.8 },
    },
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
}
async function create(app: Awaited<ReturnType<typeof buildApp>>, value = swarm()) {
  const response = await app.inject({ method: 'POST', url: '/api/swarms', payload: { value } });
  expect(response.statusCode, response.body).toBe(201);
  return SwarmResourceSchema.parse(response.json());
}

describe('visual swarm design HTTP API (SQLite, no execution)', () => {
  it('lists latest published palette versions while owners have newer drafts, filtering before pages', async () => {
    const { app, repo } = await setup();
    const original = repo.getAgentVersion('worker', 'worker-v1');
    for (const id of ['a', 'b', 'c', 'd', 'archived', 'draft-only']) {
      const source = { ...original };
      Reflect.deleteProperty(source, 'publishedAt');
      repo.createAgent({
        ...source,
        id,
        state: 'draft',
        versionId: null,
        revision: 0,
        name: ['b', 'd'].includes(id) ? 'Matching published' : 'Other published',
      });
      if (id !== 'draft-only') repo.publishAgent(id, 0, `${id}-v1`);
    }
    repo.archiveAgent('archived', 1);
    const draft = repo.editPublishedAgent('b', 'b-v1', 1);
    if (draft.state !== 'draft') throw new Error('Expected draft fixture');
    repo.updateAgent({ ...draft, name: 'Latest matching published' }, 2);
    repo.publishAgent('b', 3, 'b-v2');
    const unpublished = repo.editPublishedAgent('b', 'b-v2', 4);
    if (unpublished.state !== 'draft') throw new Error('Expected draft fixture');
    repo.updateAgent({ ...unpublished, name: 'Private unpublished title' }, 5);
    const page = await app.inject('/api/swarm-agent-library?search=MATCHING&limit=1');
    expect(page.statusCode).toBe(200);
    expect(page.json().items).toHaveLength(1);
    expect(page.json().items[0].value.id).toBe('b');
    expect(page.json().items[0].value.versionId).toBe('b-v2');
    expect(page.json().items[0].value.name).toBe('Latest matching published');
    expect(page.json().items[0].revision).toBe(6);
    expect(page.json().nextCursor).toBe('b');
    const next = (
      await app.inject('/api/swarm-agent-library?search=matching&limit=1&cursor=b')
    ).json();
    expect(next.items[0].value.id).toBe('d');
    expect(next.nextCursor).toBe(null);
    const all = (await app.inject('/api/swarm-agent-library')).json();
    expect(all.items.map((item: { value: { id: string } }) => item.value.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'worker',
    ]);
    expect((await app.inject('/api/swarm-agent-library?search=unpublished')).json().items).toEqual(
      [],
    );
  });
  it('persists 50 independent instances, complete layout and viewport after reload', async () => {
    const { app, path } = await setup();
    const source = swarm(50);
    source.dataConnections = [
      DataConnectionSchema.parse({
        id: 'persistent-typed-edge',
        source: { nodeId: 'node-0', portId: 'answer' },
        target: { nodeId: 'node-1', portId: 'question' },
        condition: { op: 'equals', path: '', value: 'ready' },
        mapping: { kind: 'select', path: '' },
        validationMode: 'dynamic',
        delivery: 'on_completion',
        activation: 'none',
        correlation: 'new',
        queue: 'latest',
        required: false,
      }),
    ];
    const created = await create(app, source);
    expect(created.value.id).not.toBe(source.id);
    expect(created.value.metadata.createdAt).not.toBe(timestamp);
    expect(created.value.agentNodes).toEqual(source.agentNodes);
    const moved = {
      ...created.value,
      canvas: {
        ...created.value.canvas,
        nodes: { ...created.value.canvas.nodes, 'node-0': { x: 900, y: 700 } },
      },
    };
    const saved = await app.inject({
      method: 'PUT',
      url: `/api/swarms/${created.value.id}`,
      payload: { value: moved, expectedRevision: 0 },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().revision).toBe(1);
    await app.close();
    apps.splice(apps.indexOf(app), 1);
    const reopened = await buildApp({
      database: openDatabase(path),
      config: parseEnvironment({ LOG_LEVEL: 'silent' }),
    });
    apps.push(reopened);
    const response = await reopened.inject(`/api/swarms/${created.value.id}/editor`);
    expect(response.statusCode).toBe(200);
    const editor = SwarmEditorResponseSchema.parse(response.json());
    expect(editor.resource.value.agentNodes).toHaveLength(50);
    expect(editor.resource.value.canvas).toEqual(moved.canvas);
    expect(editor.resource.value.dataConnections).toEqual(source.dataConnections);
    expect(editor.agents).toHaveLength(1);
    expect(editor.resource.value.agentNodes[0]!.overrides.inputDefaults.question).toBe(
      'Question 0',
    );
    expect(editor.resource.value.agentNodes[1]!.overrides.inputDefaults.question).toBe(
      'Question 1',
    );
    expect(editor.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
  });
  it('keeps old exact pins when reusable agents change and upgrades only by an explicit graph edit', async () => {
    const { app, repo } = await setup();
    const created = await create(app);
    const draft = repo.editPublishedAgent('worker', 'worker-v1', 1);
    if (draft.state !== 'draft') throw new Error('Expected draft fixture');
    repo.updateAgent({ ...draft, name: 'New worker' }, draft.revision);
    repo.publishAgent('worker', 3, 'worker-v2');
    const before = SwarmEditorResponseSchema.parse(
      (await app.inject(`/api/swarms/${created.value.id}/editor`)).json(),
    );
    expect(before.agents[0]!.name).toBe('Original worker');
    expect(
      before.resource.value.agentNodes.every((node) => node.definition.versionId === 'worker-v1'),
    ).toBe(true);
    const next = {
      ...created.value,
      agentNodes: created.value.agentNodes.map((node, index) =>
        index === 0
          ? { ...node, definition: { ...node.definition, versionId: 'worker-v2' } }
          : node,
      ),
    };
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/swarms/${created.value.id}`,
          payload: { value: next, expectedRevision: 0 },
        })
      ).statusCode,
    ).toBe(200);
    const after = SwarmEditorResponseSchema.parse(
      (await app.inject(`/api/swarms/${created.value.id}/editor`)).json(),
    );
    expect(after.agents.map((agent) => agent.versionId).sort()).toEqual(['worker-v1', 'worker-v2']);
    expect(after.resource.value.agentNodes[1]!.definition.versionId).toBe('worker-v1');
  });
  it('uses CAS for autosave and all mutations, publishes immutable history, archives and duplicates', async () => {
    const { app } = await setup();
    const created = await create(app);
    const id = created.value.id;
    const published = await app.inject({
      method: 'POST',
      url: `/api/swarms/${id}/publish`,
      payload: { expectedRevision: 0 },
    });
    expect(published.statusCode, published.body).toBe(200);
    const version = SwarmResourceSchema.parse(published.json());
    expect(version.revision).toBe(1);
    expect(version.value.state).toBe('published');
    for (const action of ['publish', 'duplicate', 'archive']) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/swarms/${id}/${action}`,
            payload: { expectedRevision: 0 },
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (await app.inject({ method: 'POST', url: `/api/swarms/${id}/${action}`, payload: {} }))
          .statusCode,
      ).toBe(400);
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/swarms/${id}/draft`,
          payload: { versionId: version.value.versionId, expectedRevision: 0 },
        })
      ).statusCode,
    ).toBe(409);
    const draft = (
      await app.inject({
        method: 'POST',
        url: `/api/swarms/${id}/draft`,
        payload: { versionId: version.value.versionId, expectedRevision: 1 },
      })
    ).json();
    expect(draft.revision).toBe(2);
    const modified = { ...draft.value, name: 'Edited team' };
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/swarms/${id}`,
          payload: { value: modified, expectedRevision: 2 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/swarms/${id}`,
          payload: { value: modified, expectedRevision: 2 },
        })
      ).statusCode,
    ).toBe(409);
    expect((await app.inject(`/api/swarms/${id}/versions`)).json().items).toEqual([version.value]);
    expect(
      (await app.inject(`/api/swarms/${id}/versions/${version.value.versionId}`)).json().value,
    ).toEqual(version.value);
    const historical = (
      await app.inject(`/api/swarms/${id}/editor?versionId=${version.value.versionId}`)
    ).json();
    expect(historical.resource.value).toEqual(version.value);
    expect(historical.resource.revision).toBe(3);
    const copy = await app.inject({
      method: 'POST',
      url: `/api/swarms/${id}/duplicate`,
      payload: { expectedRevision: 3 },
    });
    expect(copy.statusCode).toBe(201);
    expect(copy.json().value.id).not.toBe(id);
    expect(copy.json().revision).toBe(0);
    expect(copy.json().value.agentNodes).toEqual(modified.agentNodes);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/swarms/${id}/archive`,
          payload: { expectedRevision: 3 },
        })
      ).json().archivedAt,
    ).toBeTypeOf('string');
    expect((await app.inject('/api/swarms')).json().items).toHaveLength(1);
    expect((await app.inject('/api/swarms?includeArchived=true')).json().items).toHaveLength(2);
  });
  it('round-trips complete graphs, controls and independent communication/data connections', async () => {
    const { app } = await setup();
    const graph = parseEntity('swarm_definition', {
      ...swarm(),
      controlNodes: [{ id: 'end', kind: 'end', name: 'Finish', outcome: 'completed' }],
      canvas: { ...swarm().canvas, nodes: { ...swarm().canvas.nodes, end: { x: 100, y: 500 } } },
      dataConnections: [
        {
          id: 'edge',
          source: { nodeId: 'node-0', portId: 'answer' },
          target: { nodeId: 'node-1', portId: 'question' },
        },
      ],
      communicationChannels: [
        {
          id: 'channel',
          senderId: 'node-1',
          recipientId: 'node-0',
          allowedMessageTypes: ['information_request'],
          maxMessages: 5,
        },
      ],
    });
    const created = await create(app, graph);
    const exported = await app.inject(`/api/swarms/${created.value.id}/export`);
    expect(exported.headers['content-disposition']).toContain(`swarm-${created.value.id}.json`);
    expect(deserializeEntity('swarm_definition', exported.body)).toEqual(created.value);
    const imported = await app.inject({
      method: 'POST',
      url: '/api/swarms/import',
      payload: { serialized: exported.body },
    });
    expect(imported.statusCode, imported.body).toBe(201);
    const copy = imported.json().value;
    for (const field of [
      'agentNodes',
      'controlNodes',
      'dataConnections',
      'communicationChannels',
      'canvas',
      'executionPolicy',
    ])
      expect(copy[field]).toEqual(created.value[field as keyof SwarmDefinition]);
    expect(copy.id).not.toBe(created.value.id);
  });
  it('preserves unresolved draft references and blocks publication atomically with actionable diagnostics', async () => {
    const { app, database } = await setup();
    const graph = swarm();
    graph.agentNodes[0]!.definition.versionId = 'unavailable-version';
    const created = await create(app, graph);
    const id = created.value.id;
    const editor = SwarmEditorResponseSchema.parse(
      (await app.inject(`/api/swarms/${id}/editor`)).json(),
    );
    expect(editor.agents).toHaveLength(1);
    expect(editor.diagnostics.some((item) => item.severity === 'error')).toBe(true);
    const result = await app.inject({
      method: 'POST',
      url: `/api/swarms/${id}/publish`,
      payload: { expectedRevision: 0 },
    });
    expect(result.statusCode).toBe(400);
    expect(result.json().error.diagnostics.length).toBeGreaterThan(0);
    expect((await app.inject(`/api/swarms/${id}`)).json().revision).toBe(0);
    expect(
      database.sqlite
        .prepare('SELECT count(*) AS count FROM swarm_versions WHERE definition_id = ?')
        .get(id),
    ).toEqual({ count: 0 });
    const exported = await app.inject(`/api/swarms/${id}/export`);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/swarms/import',
          payload: { serialized: exported.body },
        })
      ).statusCode,
    ).toBe(201);
  });
  it('rejects publish of invalid defaults, expanded limits and dangling structural endpoints', async () => {
    const { app } = await setup();
    const cases = [
      {
        ...swarm(),
        agentNodes: swarm().agentNodes.map((node, index) =>
          index === 0
            ? { ...node, overrides: { ...node.overrides, inputDefaults: { question: 45 } } }
            : node,
        ),
      },
      {
        ...swarm(),
        agentNodes: swarm().agentNodes.map((node, index) =>
          index === 0
            ? { ...node, overrides: { ...node.overrides, limits: { maxTurns: 11 } } }
            : node,
        ),
      },
      {
        ...swarm(),
        dataConnections: [
          {
            id: 'broken-edge',
            source: { nodeId: 'node-0', portId: 'absent' },
            target: { nodeId: 'missing-node', portId: 'question' },
          },
        ],
      },
      { ...swarm(), canvas: { nodes: { ghost: { x: 1, y: 2 } } } },
    ];
    for (const graph of cases) {
      const created = await create(app, graph as SwarmDefinition);
      const validated = await app.inject({
        method: 'POST',
        url: '/api/swarms/validate',
        payload: { value: created.value },
      });
      expect(validated.statusCode).toBe(200);
      expect(validated.json().valid).toBe(false);
      const published = await app.inject({
        method: 'POST',
        url: `/api/swarms/${created.value.id}/publish`,
        payload: { expectedRevision: 0 },
      });
      expect(published.statusCode).toBe(400);
    }
  });
  it('filters before cursor pagination and validates malformed/oversized imports and path IDs', async () => {
    const { app, repo } = await setup();
    for (const id of ['a', 'b', 'c', 'd'])
      repo.createSwarm({
        ...swarm(),
        id,
        name: ['b', 'd'].includes(id) ? 'Matching team' : 'Other',
      });
    const first = (await app.inject('/api/swarms?search=MATCH&state=draft&limit=1')).json();
    expect(first.items[0].value.id).toBe('b');
    expect(first.nextCursor).toBe('b');
    const second = (await app.inject('/api/swarms?search=match&limit=1&cursor=b')).json();
    expect(second.items[0].value.id).toBe('d');
    expect(second.nextCursor).toBe(null);
    expect((await app.inject('/api/swarms/missing')).statusCode).toBe(404);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/api/swarms/wrong',
          payload: { value: swarm(), expectedRevision: 0 },
        })
      ).statusCode,
    ).toBe(400);
    for (const serialized of [
      '{',
      JSON.stringify(swarm()),
      JSON.stringify({
        format: 'swarm-studio',
        formatVersion: 99,
        kind: 'swarm_definition',
        value: swarm(),
      }),
      'x'.repeat(4_194_305),
    ])
      expect(
        (await app.inject({ method: 'POST', url: '/api/swarms/import', payload: { serialized } }))
          .statusCode,
      ).toBe(400);
    let deep: unknown = {};
    for (let index = 0; index < 70; index++) deep = { nested: deep };
    expect(
      (await app.inject({ method: 'POST', url: '/api/swarms/validate', payload: { value: deep } }))
        .statusCode,
    ).toBe(400);
  });
});

describe('authoritative communication and readiness publication gates', () => {
  it('uses the same configured runtime metadata for both APIs and permits metadata-only publication', async () => {
    const runtimes = createDefaultRuntimeCatalog();
    runtimes[0]!.configSchema = { type: 'object', required: ['deployment'] };
    const { app, repo } = await setup({ runtimes });
    const original = repo.getAgentVersion('worker', 'worker-v1');
    const draft = repo.editPublishedAgent('worker', 'worker-v1', 1);
    if (draft.state !== 'draft') throw new Error('Expected draft');
    repo.updateAgent(
      { ...draft, runtime: { ...original.runtime, config: { deployment: 'test' } } },
      2,
    );
    repo.publishAgent('worker', 3, 'worker-v2');
    const invalid = await create(app);
    const rejected = await app.inject({
      method: 'POST',
      url: `/api/swarms/${invalid.value.id}/publish`,
      payload: { expectedRevision: 0 },
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'runtime.config', nodeId: 'node-0' }),
    );
    const graph = swarm();
    graph.agentNodes.forEach((node) => {
      node.definition.versionId = 'worker-v2';
    });
    const valid = await create(app, graph);
    const validation = await app.inject({
      method: 'POST',
      url: '/api/swarms/validate',
      payload: { value: valid.value },
    });
    expect(validation.json().valid).toBe(true);
    expect(validation.json().diagnostics).toContainEqual(
      expect.objectContaining({ code: 'runtime.execution_unavailable', severity: 'warning' }),
    );
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/swarms/${valid.value.id}/publish`,
          payload: { expectedRevision: 0 },
        })
      ).statusCode,
    ).toBe(200);
    const agentValidation = await app.inject({
      method: 'POST',
      url: '/api/agents/validate',
      payload: { value: original },
    });
    expect(agentValidation.statusCode).toBe(400);
  });
  it('rejects unknown runtime/tool/workspace/credential references from stored pins, atomically', async () => {
    const { app, repo, database } = await setup();
    const original = repo.getAgentVersion('worker', 'worker-v1');
    const draft = repo.editPublishedAgent('worker', 'worker-v1', 1);
    if (draft.state !== 'draft') throw new Error('Expected draft');
    repo.updateAgent(
      {
        ...draft,
        runtime: {
          ...original.runtime,
          runtimeId: 'unregistered',
          credentialRef: 'missing-credential',
          workspaceId: 'missing-workspace',
        },
        tools: [
          { toolId: 'unknown-tool', version: '1', approval: 'never', resourcePermissions: {} },
        ],
      },
      2,
    );
    repo.publishAgent('worker', 3, 'worker-v2');
    const graph = swarm();
    graph.agentNodes.forEach((node) => {
      node.definition.versionId = 'worker-v2';
    });
    const created = await create(app, graph);
    const validation = await app.inject({
      method: 'POST',
      url: '/api/swarms/validate',
      payload: { value: created.value },
    });
    expect(validation.json().valid).toBe(false);
    for (const code of [
      'runtime.unregistered',
      'tool.unregistered',
      'runtime.credential_reference',
      'runtime.workspace_reference',
    ])
      expect(validation.json().diagnostics).toContainEqual(
        expect.objectContaining({ code, severity: 'error', nodeId: 'node-0' }),
      );
    const published = await app.inject({
      method: 'POST',
      url: `/api/swarms/${created.value.id}/publish`,
      payload: { expectedRevision: 0 },
    });
    expect(published.statusCode).toBe(400);
    expect(repo.getSwarmRecord(created.value.id).revision).toBe(0);
    expect(
      database.sqlite
        .prepare('SELECT count(*) AS count FROM swarm_versions WHERE definition_id = ?')
        .get(created.value.id),
    ).toEqual({ count: 0 });
  });
  it('persists invalid drafts but prevents bypassing typed-input and channel endpoint validation', async () => {
    const { app } = await setup();
    const graph = swarm(1);
    graph.agentNodes[0]!.overrides.inputDefaults = {};
    graph.controlNodes.push({
      id: 'end',
      kind: 'end',
      name: 'End',
      outcome: 'completed',
      inputPorts: [],
      outputPorts: [],
    });
    const created = await create(
      app,
      parseEntity('swarm_definition', {
        ...graph,
        communicationChannels: [
          {
            id: 'invalid-channel',
            senderId: 'node-0',
            recipientId: 'end',
            allowedMessageTypes: ['conversation'],
            activatesRecipient: true,
          },
        ],
      }),
    );
    const validated = await app.inject({
      method: 'POST',
      url: '/api/swarms/validate',
      payload: { value: created.value },
    });
    expect(validated.json().valid).toBe(false);
    expect(validated.json().diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'input.unresolved', nodeId: 'node-0', portId: 'question' }),
        expect.objectContaining({
          code: 'communication.node_missing',
          channelId: 'invalid-channel',
        }),
      ]),
    );
    // A frontend claim cannot replace persisted authoritative validation.
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/swarms/${created.value.id}/publish`,
          payload: { expectedRevision: 0, valid: true },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/swarms/${created.value.id}/publish`,
          payload: { expectedRevision: 0 },
        })
      ).statusCode,
    ).toBe(400);
  });
});

describe('authoritative completion activation publication', () => {
  for (const completion of ['end_node', 'outputs_ready'] as const) {
    it(`blocks unreachable ${completion} publication and accepts its explicitly activated counterpart`, async () => {
      const { app, repo } = await setup();
      const original = repo.getAgentVersion('worker', 'worker-v1');
      for (const id of ['starter', 'blocked']) {
        const source = { ...original };
        Reflect.deleteProperty(source, 'publishedAt');
        repo.createAgent({
          ...source,
          id,
          state: 'draft',
          versionId: null,
          revision: 0,
          inputPorts: [],
          activation: { mode: id === 'starter' ? 'manual' : 'message', allowReactivation: true },
        });
        repo.publishAgent(id, 0, `${id}-v1`);
      }
      const graph = parseEntity('swarm_definition', {
        ...swarm(0),
        agentNodes: ['starter', 'blocked'].map((id) => ({
          kind: 'agent',
          id,
          definition: { definitionId: id, versionId: `${id}-v1` },
        })),
        controlNodes:
          completion === 'end_node'
            ? [
                {
                  id: 'end',
                  kind: 'end',
                  name: 'End',
                  outcome: 'completed',
                  inputPorts: [
                    { id: 'input', name: 'Input', direction: 'input', schema: { type: 'string' } },
                  ],
                },
              ]
            : [],
        dataConnections:
          completion === 'end_node'
            ? [
                {
                  id: 'finish',
                  source: { nodeId: 'blocked', portId: 'answer' },
                  target: { nodeId: 'end', portId: 'input' },
                },
              ]
            : [],
        outputs:
          completion === 'outputs_ready'
            ? [{ port: original.outputPorts[0], source: { nodeId: 'blocked', portId: 'answer' } }]
            : [],
        executionPolicy: { completion },
        canvas: {
          nodes: {
            starter: { x: 0, y: 0 },
            blocked: { x: 100, y: 0 },
            ...(completion === 'end_node' ? { end: { x: 200, y: 0 } } : {}),
          },
        },
      });
      const created = await create(app, graph);
      const expectedCode =
        completion === 'end_node' ? 'completion.end_inactive' : 'completion.output_inactive';
      const validation = await app.inject({
        method: 'POST',
        url: '/api/swarms/validate',
        payload: { value: created.value },
      });
      expect(validation.json().valid).toBe(false);
      expect(validation.json().diagnostics).toContainEqual(
        expect.objectContaining({
          code: expectedCode,
          severity: 'error',
          nodeId: completion === 'end_node' ? 'end' : 'blocked',
        }),
      );
      const rejected = await app.inject({
        method: 'POST',
        url: `/api/swarms/${created.value.id}/publish`,
        payload: { expectedRevision: 0 },
      });
      expect(rejected.statusCode).toBe(400);
      expect(rejected.json().error.diagnostics).toContainEqual(
        expect.objectContaining({ code: expectedCode }),
      );
      expect(repo.getSwarmRecord(created.value.id).revision).toBe(0);
      const activated = parseEntity('swarm_definition', {
        ...created.value,
        communicationChannels: [
          {
            id: 'start-message',
            senderId: 'starter',
            recipientId: 'blocked',
            allowedMessageTypes: ['task_assignment'],
            activatesRecipient: true,
          },
        ],
      });
      const updated = await app.inject({
        method: 'PUT',
        url: `/api/swarms/${created.value.id}`,
        payload: { value: activated, expectedRevision: 0 },
      });
      expect(updated.statusCode).toBe(200);
      const accepted = await app.inject({
        method: 'POST',
        url: `/api/swarms/${created.value.id}/publish`,
        payload: { expectedRevision: 1 },
      });
      expect(accepted.statusCode, accepted.body).toBe(200);
    });
  }
});
