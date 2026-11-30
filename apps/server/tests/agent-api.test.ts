import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  openDatabase,
  DefinitionRepository,
  ConfigurationRepository,
} from '@swarm-studio/database';
import { parseEntity, deserializeEntity } from '@swarm-studio/domain';
import { AgentResourceSchema } from '@swarm-studio/shared/agent-api';
import type { AgentCatalog } from '@swarm-studio/shared/agent-api';
import { buildApp } from '../src/app.js';
import { parseEnvironment } from '../src/config.js';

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
  const directory = await mkdtemp(join(tmpdir(), 'swarm-agent-api-'));
  directories.push(directory);
  const path = join(directory, 'state.sqlite');
  const database = openDatabase(path);
  const app = await buildApp({
    database,
    config: parseEnvironment({ LOG_LEVEL: 'silent' }),
    ...(agentCatalog ? { agentCatalog } : {}),
  });
  apps.push(app);
  return { app, database, path, directory };
}
function agent(id = 'untrusted-client-id') {
  return parseEntity('agent_definition', {
    id,
    state: 'draft',
    name: 'Research assistant',
    description: 'Custom domain',
    tags: ['research'],
    roleDescription: 'Assess evidence',
    systemInstructions: 'Follow the user objective.',
    runtime: {
      runtimeId: 'unknown-imported-profile',
      config: { arbitrary: { exact: [1, false, 'keep'] } },
    },
    inputPorts: [
      {
        id: 'stable-input',
        name: 'Question',
        direction: 'input',
        schema: { type: 'string' },
        default: 'Find evidence',
      },
    ],
    outputPorts: [
      {
        id: 'stable-output',
        name: 'Report',
        direction: 'output',
        schema: { type: 'object', properties: { password: { type: 'string' } } },
      },
    ],
    metadata: { createdAt: timestamp, updatedAt: timestamp },
  });
}
describe('agent definition HTTP API (SQLite, no runtime invocation)', () => {
  it('creates with server identity, persists reloads, renames stable ports and compares revisions', async () => {
    const { app, path } = await setup();
    const created = await app.inject({
      method: 'POST',
      url: '/api/agents',
      payload: { value: agent() },
    });
    expect(created.statusCode).toBe(201);
    const record = AgentResourceSchema.parse(created.json());
    expect(record.value.id).not.toBe('untrusted-client-id');
    expect(record.value.metadata.createdAt).not.toBe(timestamp);
    const value = {
      ...record.value,
      inputPorts: record.value.inputPorts.map((port) => ({ ...port, name: 'Renamed' })),
    };
    const update = await app.inject({
      method: 'PUT',
      url: `/api/agents/${value.id}`,
      payload: { value, expectedRevision: 0 },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json().value.inputPorts[0].id).toBe('stable-input');
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: `/api/agents/${value.id}`,
          payload: { value, expectedRevision: 0 },
        })
      ).statusCode,
    ).toBe(409);
    await app.close();
    apps.splice(apps.indexOf(app), 1);
    const database = openDatabase(path);
    const reloaded = await buildApp({
      database,
      config: parseEnvironment({ LOG_LEVEL: 'silent' }),
    });
    apps.push(reloaded);
    const persisted = await reloaded.inject(`/api/agents/${value.id}`);
    expect(persisted.json().revision).toBe(1);
    expect(persisted.json().value.runtime.config).toEqual(value.runtime.config);
    expect(persisted.json().value.inputPorts[0].name).toBe('Renamed');
  });
  it('publishes immutable history, enforces CAS for mutations and creates fresh drafts/copies', async () => {
    const { app } = await setup();
    const created = (
      await app.inject({ method: 'POST', url: '/api/agents', payload: { value: agent() } })
    ).json();
    const id = created.value.id;
    const published = (
      await app.inject({
        method: 'POST',
        url: `/api/agents/${id}/publish`,
        payload: { expectedRevision: 0 },
      })
    ).json();
    expect(published.revision).toBe(1);
    expect(published.value.state).toBe('published');
    for (const action of ['publish', 'duplicate', 'archive']) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/agents/${id}/${action}`,
            payload: { expectedRevision: 0 },
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (await app.inject({ method: 'POST', url: `/api/agents/${id}/${action}`, payload: {} }))
          .statusCode,
      ).toBe(400);
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/agents/${id}/draft`,
          payload: { expectedRevision: 0, versionId: published.value.versionId },
        })
      ).statusCode,
    ).toBe(409);
    const draft = (
      await app.inject({
        method: 'POST',
        url: `/api/agents/${id}/draft`,
        payload: { expectedRevision: 1, versionId: published.value.versionId },
      })
    ).json();
    expect(draft.revision).toBe(2);
    await app.inject({
      method: 'PUT',
      url: `/api/agents/${id}`,
      payload: { value: { ...draft.value, name: 'Changed' }, expectedRevision: 2 },
    });
    const history = (await app.inject(`/api/agents/${id}/versions`)).json();
    expect(history.items).toEqual([published.value]);
    expect(
      (await app.inject(`/api/agents/${id}/versions/${published.value.versionId}`)).json().value,
    ).toEqual(published.value);
    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/agents/${id}/duplicate`,
      payload: { expectedRevision: 3 },
    });
    expect(duplicate.statusCode).toBe(201);
    expect(duplicate.json().revision).toBe(0);
    expect(duplicate.json().value.inputPorts).toEqual(draft.value.inputPorts);
    expect(duplicate.json().value.id).not.toBe(id);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/agents/${id}/archive`,
          payload: { expectedRevision: 3 },
        })
      ).json().archivedAt,
    ).toBeTypeOf('string');
    expect((await app.inject('/api/agents')).json().items).toHaveLength(1);
    expect((await app.inject('/api/agents?includeArchived=true')).json().items).toHaveLength(2);
  });
  it('filters sparse matches before cursor pagination', async () => {
    const { app, database } = await setup();
    const repo = new DefinitionRepository(database);
    for (const id of ['a', 'b', 'c', 'd', 'e'])
      repo.createAgent({
        ...agent(id),
        name: ['b', 'd', 'e'].includes(id) ? 'Match case' : 'Other',
        tags: ['b', 'd'].includes(id) ? ['chosen'] : [],
      });
    const first = (
      await app.inject(
        '/api/agents?search=MATCH&tag=chosen&state=draft&runtimeId=unknown-imported-profile&limit=1',
      )
    ).json();
    expect(first.items.map((item: { value: { id: string } }) => item.value.id)).toEqual(['b']);
    expect(first.nextCursor).toBe('b');
    const second = (
      await app.inject(`/api/agents?search=match&tag=chosen&limit=1&cursor=${first.nextCursor}`)
    ).json();
    expect(second.items[0].value.id).toBe('d');
    expect(second.nextCursor).toBe(null);
  });
  it('round-trips versioned exports/imports with exact configuration and ports', async () => {
    const { app } = await setup();
    const source = (
      await app.inject({ method: 'POST', url: '/api/agents', payload: { value: agent() } })
    ).json();
    const exported = await app.inject(`/api/agents/${source.value.id}/export`);
    expect(exported.headers['content-disposition']).toContain(`agent-${source.value.id}.json`);
    expect(deserializeEntity('agent_definition', exported.body)).toEqual(source.value);
    const imported = await app.inject({
      method: 'POST',
      url: '/api/agents/import',
      payload: { serialized: exported.body },
    });
    expect(imported.statusCode, imported.body.slice(0, 2000)).toBe(201);
    expect(imported.json().value.id).not.toBe(source.value.id);
    expect(imported.json().value.runtime).toEqual(source.value.runtime);
    expect(imported.json().value.outputPorts).toEqual(source.value.outputPorts);
    for (const serialized of [
      '{',
      JSON.stringify({ ...exported.json(), formatVersion: 99 }),
      JSON.stringify(source.value),
    ])
      expect(
        (await app.inject({ method: 'POST', url: '/api/agents/import', payload: { serialized } }))
          .statusCode,
      ).toBe(400);
  });
  it('imports entities larger than the shell body limit and preserves unresolved references', async () => {
    const { app } = await setup();
    const source = {
      ...agent(),
      systemInstructions: 'x'.repeat(1_100_000),
      runtime: {
        ...agent().runtime,
        credentialRef: 'external-credential',
        workspaceId: 'external-workspace',
      },
      tools: [
        { toolId: 'external-tool', version: '2', approval: 'always', resourcePermissions: {} },
      ],
    };
    const serialized = JSON.stringify({
      format: 'swarm-studio',
      formatVersion: 1,
      kind: 'agent_definition',
      value: source,
    });
    const imported = await app.inject({
      method: 'POST',
      url: '/api/agents/import',
      payload: { serialized },
    });
    expect(imported.statusCode, imported.body.slice(0, 2000)).toBe(201);
    expect(imported.json().value.runtime.credentialRef).toBe('external-credential');
    expect(imported.json().value.runtime.workspaceId).toBe('external-workspace');
    expect(imported.json().value.tools).toEqual(source.tools);
    const exported = await app.inject(`/api/agents/${imported.json().value.id}/export`);
    expect(exported.json().value.systemInstructions).toHaveLength(1_100_000);
    const oversized = JSON.stringify({
      format: 'swarm-studio',
      formatVersion: 1,
      kind: 'agent_definition',
      value: { ...source, systemInstructions: 'x'.repeat(4_194_305) },
    });
    const rejected = await app.inject({
      method: 'POST',
      url: '/api/agents/import',
      payload: { serialized: oversized },
    });
    expect(rejected.statusCode).toBe(400);
  });
  it('rejects inline credentials and unsafe historical records without leaking values', async () => {
    const { app, database } = await setup();
    const secret = 'never-echo-this-secret';
    const value = {
      ...agent('legacy'),
      runtime: { runtimeId: 'custom', config: { nested: { apiKey: secret } } },
    };
    const denied = await app.inject({ method: 'POST', url: '/api/agents', payload: { value } });
    expect(denied.statusCode).toBe(400);
    expect(denied.body).not.toContain(secret);
    const repo = new DefinitionRepository(database);
    repo.createAgent(agent('legacy'));
    database.sqlite
      .prepare('UPDATE agent_definitions SET draft = ? WHERE id = ?')
      .run(JSON.stringify(value), 'legacy');
    for (const url of ['/api/agents/legacy', '/api/agents', '/api/agents/legacy/export']) {
      const response = await app.inject(url);
      expect(response.statusCode).toBe(400);
      expect(response.body).not.toContain(secret);
    }
  });
  it('returns actionable duplicate-port and schema diagnostics without submitted values', async () => {
    const { app } = await setup();
    const value = agent();
    const privateName = 'private-submitted-port-name';
    const invalid = {
      ...value,
      inputPorts: [
        { ...value.inputPorts[0], name: privateName },
        { ...value.inputPorts[0], id: 'second', name: privateName },
      ],
    };
    for (const url of ['/api/agents/validate', '/api/agents']) {
      const response = await app.inject({ method: 'POST', url, payload: { value: invalid } });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.diagnostics).toContainEqual(
        expect.objectContaining({ message: 'Duplicate port name' }),
      );
      expect(response.body).not.toContain(privateName);
    }
    const privateType = 'private-invalid-schema-type';
    const response = await app.inject({
      method: 'POST',
      url: '/api/agents/validate-port',
      payload: { port: { ...value.inputPorts[0], schema: { type: privateType } } },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.diagnostics).toContainEqual(
      expect.objectContaining({
        path: '/schema',
        message: 'Schema cannot be compiled; check references and supported keywords',
      }),
    );
    expect(response.body).not.toContain(privateType);
  });
  it('validates schema/default/example payloads and duplicate port names with bounded requests', async () => {
    const { app } = await setup();
    const value = agent();
    const invalid = {
      ...value,
      inputPorts: [...value.inputPorts, { ...value.inputPorts[0], id: 'second' }],
    };
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/agents/validate',
          payload: { value: invalid },
        })
      ).statusCode,
    ).toBe(400);
    const port = value.inputPorts[0]!;
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/agents/validate-port',
          payload: { port, example: 5 },
        })
      ).json().valid,
    ).toBe(false);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/agents/validate-port',
          payload: { port: { ...port, schema: { type: 'wrong' } } },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/agents/validate-port',
          payload: { port: { ...port, default: 5 } },
        })
      ).statusCode,
    ).toBe(400);
    let deep: unknown = {};
    for (let depth = 0; depth < 70; depth++) deep = { child: deep };
    expect(
      (await app.inject({ method: 'POST', url: '/api/agents/validate', payload: { value: deep } }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/api/agents/wrong',
          payload: { value, expectedRevision: 0 },
        })
      ).statusCode,
    ).toBe(400);
    expect((await app.inject('/api/agents/missing')).statusCode).toBe(404);
  });
  it('catalog projects credential and workspace labels without locators/paths', async () => {
    const { app, database, directory } = await setup();
    const config = new ConfigurationRepository(database);
    config.createCredentialReference({
      id: 'reference',
      provider: 'custom',
      label: 'Label',
      store: 'protected_file',
      locator: 'private-locator',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    config.createWorkspace({
      id: 'workspace',
      name: 'Workspace',
      path: directory,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    const response = await app.inject('/api/agent-catalog');
    expect(response.statusCode).toBe(200);
    expect(response.json().tools).toEqual([]);
    expect(response.json().credentialReferences).toEqual([
      { id: 'reference', provider: 'custom', label: 'Label' },
    ]);
    expect(response.json().workspaces).toEqual([{ id: 'workspace', name: 'Workspace' }]);
    expect(response.body).not.toContain('private-locator');
    expect(response.body).not.toContain(directory);
  });
  it('validates registered tool permission schemas using explicit metadata-only test fixtures', async () => {
    const { app } = await setup({
      tools: [
        {
          id: 'test-fixture-tool',
          version: '1',
          name: 'Test fixture tool',
          description: 'Metadata fixture; no integration',
          executionAvailable: false,
          unavailableReason: 'Test only; no executor',
          resourcePermissionsSchema: {
            type: 'object',
            properties: { scope: { const: 'read' } },
            required: ['scope'],
            additionalProperties: false,
          },
        },
      ],
    });
    const value = {
      ...agent(),
      tools: [
        {
          toolId: 'test-fixture-tool',
          version: '1',
          approval: 'always',
          resourcePermissions: { scope: 'read' },
        },
      ],
    };
    const created = await app.inject({ method: 'POST', url: '/api/agents', payload: { value } });
    expect(created.statusCode).toBe(201);
    expect(created.json().value.tools[0].resourcePermissions).toEqual({ scope: 'read' });
    const denied = await app.inject({
      method: 'POST',
      url: '/api/agents',
      payload: {
        value: {
          ...value,
          tools: [{ ...value.tools[0], resourcePermissions: { scope: 'write' } }],
        },
      },
    });
    expect(denied.statusCode).toBe(400);
    expect(denied.json().error.diagnostics[0].code).toBe('tool.permissions');
  });
});
