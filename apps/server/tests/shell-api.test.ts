import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ConfigurationRepository,
  DefinitionRepository,
  RuntimeRepository,
  openDatabase,
  type DatabaseContext,
} from '@swarm-studio/database';
import { DashboardResponseSchema, SettingsResponseSchema } from '@swarm-studio/shared';
import { buildApp } from '../src/app.js';
import { parseEnvironment } from '../src/config.js';

const timestamp = '2026-11-28T20:00:00.000Z';
const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
const directories: string[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), 'swarm-shell-'));
  directories.push(directory);
  const path = join(directory, 'state.sqlite');
  const database = openDatabase(path);
  const app = await buildApp({ database, config: parseEnvironment({ LOG_LEVEL: 'silent' }) });
  apps.push(app);
  return { app, database, directory, path };
}

function seedRuns(database: DatabaseContext) {
  const definitions = new DefinitionRepository(database);
  for (const id of ['worker', 'archived', 'deleted']) {
    definitions.createAgent({
      id,
      state: 'draft',
      name: id,
      systemInstructions: 'Test fixture',
      runtime: { runtimeId: 'test-only' },
      metadata: { createdAt: timestamp, updatedAt: timestamp },
    });
  }
  definitions.archiveAgent('archived', 0);
  definitions.deleteAgentDraft('deleted', 0);
  definitions.publishAgent('worker', 0, 'worker-v1');
  definitions.createSwarm({
    id: 'team',
    state: 'draft',
    name: 'Original pinned team',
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
  const runtime = new RuntimeRepository(database);
  for (let index = 0; index < 12; index++) {
    runtime.createRun({
      id: `run-${index}`,
      swarm: { definitionId: 'team', versionId: 'team-v1' },
      agentVersions: [
        { nodeId: 'node-a', definition: { definitionId: 'worker', versionId: 'worker-v1' } },
      ],
      state: index === 0 ? 'completed' : 'running',
      inputs: {},
      limits: {},
      createdAt: new Date(Date.parse(timestamp) + index * 1000).toISOString(),
      updatedAt: timestamp,
    });
  }
  const draft = definitions.editPublishedSwarm('team', 'team-v1');
  if (draft.state !== 'draft') throw new Error('Test fixture must be a draft');
  definitions.updateSwarm({ ...draft, name: 'Edited draft name' }, draft.revision);
  runtime.createArtifact({
    id: 'artifact-a',
    runId: 'run-0',
    producer: { kind: 'system', componentId: 'test-fixture' },
    name: 'Test output',
    description: '',
    mimeType: 'text/plain',
    sizeBytes: 0,
    checksum: 'a'.repeat(64),
    storage: { kind: 'managed', objectId: 'object-a' },
    createdAt: timestamp,
  });
  runtime.createApproval({
    id: 'approval-a',
    runId: 'run-1',
    requester: { kind: 'system', componentId: 'test-fixture' },
    source: 'tool',
    operation: { id: 'operation-a', kind: 'test', parameters: {}, fingerprint: 'b'.repeat(64) },
    reason: 'Test approval',
    createdAt: timestamp,
    expiresAt: null,
    onExpiry: 'reject',
    state: 'pending',
  });
}

describe('persisted shell API', () => {
  it('projects actual persisted counts and ten newest runs using pinned swarm names', async () => {
    const { app, database, directory } = await setup();
    seedRuns(database);
    new ConfigurationRepository(database).createWorkspace({
      id: 'workspace-a',
      name: 'Local fixture workspace',
      path: directory,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    const response = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(response.statusCode).toBe(200);
    const body = DashboardResponseSchema.parse(response.json());
    expect(body.counts).toEqual({
      agents: 1,
      swarms: 1,
      runs: 12,
      activeRuns: 11,
      pendingApprovals: 1,
      artifacts: 1,
      workspaces: 1,
    });
    expect(body.recentRuns).toHaveLength(10);
    expect(body.recentRuns[0]?.id).toBe('run-11');
    expect(body.recentRuns.at(-1)?.id).toBe('run-2');
    expect(body.recentRuns.every((run) => run.swarmName === 'Original pinned team')).toBe(true);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('returns an explicit unavailable response when no database was supplied', async () => {
    const app = await buildApp({ config: parseEnvironment({ LOG_LEVEL: 'silent' }) });
    apps.push(app);
    for (const url of ['/api/dashboard', '/api/settings']) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({
        error: { code: 'DATABASE_UNAVAILABLE', message: expect.any(String) },
      });
    }
  });

  it('persists settings through a real database reopen and rejects stale writes', async () => {
    const { app, path } = await setup();
    const initial = SettingsResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/settings' })).json(),
    );
    expect(initial.revision).toBe(0);
    const value = { ...initial.value, theme: 'light', globalConcurrency: 7 };
    const response = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { value, expectedRevision: 0 },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ value, revision: 1 });
    const stale = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { value: initial.value, expectedRevision: 0 },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ error: { code: 'REVISION_CONFLICT' } });
    await app.close();
    const reopened = openDatabase(path);
    try {
      expect(new ConfigurationRepository(reopened).getSettings()).toEqual({ value, revision: 1 });
    } finally {
      reopened.close();
    }
  });

  it('validates updates and never returns input values or raw database errors', async () => {
    const { app, database } = await setup();
    for (const payload of [
      { value: { theme: 'secret-invalid-theme' }, expectedRevision: 0 },
      { value: {}, expectedRevision: -1 },
      { value: { defaultWorkspaceId: 'unknown-workspace' }, expectedRevision: 0 },
    ]) {
      const response = await app.inject({ method: 'PUT', url: '/api/settings', payload });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'INVALID_SETTINGS' } });
      expect(response.body).not.toContain('secret-invalid-theme');
      expect(response.body).not.toContain('unknown-workspace');
    }
    const malformed = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: { 'content-type': 'application/json' },
      payload: '{"secret-invalid-json"',
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.body).not.toContain('secret-invalid-json');
    database.close();
    const failed = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(failed.statusCode).toBe(500);
    expect(failed.json()).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' },
    });
  });

  it('allows PUT preflights and rejects foreign browser writes without changing settings', async () => {
    const { app, database } = await setup();
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/settings',
      headers: { origin: 'http://127.0.0.1:5173', 'access-control-request-method': 'PUT' },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-methods']).toContain('PUT');
    for (const headers of [
      { origin: 'https://evil.example' },
      { 'sec-fetch-site': 'cross-site' },
    ]) {
      const response = await app.inject({
        method: 'PUT',
        url: '/api/settings',
        headers,
        payload: { value: { theme: 'light' }, expectedRevision: 0 },
      });
      expect(response.statusCode).toBe(403);
    }
    expect(new ConfigurationRepository(database).getSettings().revision).toBe(0);
  });

  it('serves application deep links while preserving unknown API and missing asset errors', async () => {
    const { directory } = await setup();
    await writeFile(join(directory, 'index.html'), '<!doctype html><title>Swarm Studio</title>');
    const app = await buildApp({
      staticRoot: directory,
      config: parseEnvironment({ LOG_LEVEL: 'silent', NODE_ENV: 'production' }),
    });
    apps.push(app);
    const page = await app.inject({
      method: 'GET',
      url: '/agents/example/builder',
      headers: { accept: 'text/html,application/xhtml+xml' },
    });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    for (const url of [
      '/api/missing?token=secret',
      '/api',
      '/assets/missing.js',
      '/assets/missing',
      '/favicon.ico',
    ]) {
      const response = await app.inject({ method: 'GET', url, headers: { accept: 'text/html' } });
      expect(response.statusCode).toBe(404);
      expect(response.body).not.toContain('secret');
    }
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/unknown',
          headers: { accept: 'application/json' },
        })
      ).statusCode,
    ).toBe(404);
  });
});
