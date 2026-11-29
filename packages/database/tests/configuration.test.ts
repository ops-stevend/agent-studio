import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseContext } from '../src/connection.js';
import { ConfigurationRepository } from '../src/configuration.js';
import { backupDatabase } from '../src/backup.js';
import { migrateDatabase } from '../src/migrations.js';
import { DefinitionRepository } from '../src/definitions.js';
import { ConflictError } from '../src/errors.js';
import { seed, timestamp } from './fixtures.js';

describe('configuration, migrations, and recovery', () => {
  let directory: string;
  let context: DatabaseContext;
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'swarm-recovery-'));
    context = openDatabase(join(directory, 'studio.sqlite'));
  });
  afterEach(() => {
    context.close();
    rmSync(directory, { recursive: true, force: true });
  });

  it('enables foreign keys, WAL, busy timeout, and repeatable migrations', () => {
    expect(context.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(context.sqlite.pragma('recursive_triggers', { simple: true })).toBe(1);
    expect(context.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(context.sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
    expect(migrateDatabase(context.sqlite)).toEqual([]);
    expect(context.sqlite.pragma('foreign_key_check')).toEqual([]);
  });

  it('rolls failed migrations back and refuses changed applied migration files', () => {
    const source = join(directory, 'migrations');
    const fresh = openDatabase(join(directory, 'migrate.sqlite'), { migrate: false });
    try {
      mkdirSync(source);
      const path = join(source, '0001_probe.sql');
      writeFileSync(path, 'CREATE TABLE probe (id TEXT); INSERT INTO missing_table VALUES (1);');
      expect(() => migrateDatabase(fresh.sqlite, source)).toThrow();
      expect(
        fresh.sqlite.prepare("SELECT name FROM sqlite_master WHERE name = 'probe'").get(),
      ).toBeUndefined();
      expect(fresh.sqlite.prepare('SELECT COUNT(*) AS n FROM _swarm_migrations').get()).toEqual({
        n: 0,
      });
      writeFileSync(path, 'CREATE TABLE probe (id TEXT);');
      expect(migrateDatabase(fresh.sqlite, source)).toEqual(['0001_probe.sql']);
      writeFileSync(path, 'CREATE TABLE changed (id TEXT);');
      expect(() => migrateDatabase(fresh.sqlite, source)).toThrow('checksum changed');
    } finally {
      fresh.close();
    }
  });

  it('persists canonical workspaces/settings with optimistic conflicts and stores only credential metadata', () => {
    const repository = new ConfigurationRepository(context);
    const workspace = repository.createWorkspace({
      id: 'workspace-a',
      name: 'Workspace',
      path: directory,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    const next = repository.updateWorkspace({ ...workspace, name: 'Renamed' }, 0);
    expect(next.revision).toBe(1);
    expect(() => repository.updateWorkspace(workspace, 0)).toThrow(ConflictError);
    const settings = repository.updateSettings(
      { theme: 'light', defaultWorkspaceId: workspace.id },
      0,
    );
    expect(settings.revision).toBe(1);
    expect(() => repository.updateSettings({ theme: 'dark' }, 0)).toThrow(ConflictError);
    expect(() => repository.updateSettings({ apiKey: 'never-store-this' }, 1)).toThrow();
    expect(() =>
      repository.createCredentialReference({
        id: 'credential-a',
        provider: 'provider',
        label: 'Provider',
        store: 'protected_file',
        locator: 'opaque-key',
        createdAt: timestamp,
        updatedAt: timestamp,
        secret: 'never-store-this',
      }),
    ).toThrow();
    repository.createCredentialReference({
      id: 'credential-a',
      provider: 'provider',
      label: 'Provider',
      store: 'protected_file',
      locator: 'opaque-key',
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    expect(repository.getCredentialReference('credential-a')?.locator).toBe('opaque-key');
    const path = context.path;
    context.close();
    context = openDatabase(path);
    const reopened = new ConfigurationRepository(context);
    expect(reopened.getWorkspace(workspace.id)?.name).toBe('Renamed');
    expect(reopened.getSettings().value.theme).toBe('light');
    const stored = context.sqlite.prepare('SELECT value FROM credential_references').get() as {
      value: string;
    };
    expect(stored.value).not.toContain('never-store-this');
  });

  it('backs up committed WAL data and never overwrites an existing destination', async () => {
    seed(context);
    const path = join(directory, 'backup.sqlite');
    await backupDatabase(context, path);
    const backup = openDatabase(path);
    try {
      expect(new DefinitionRepository(backup).getAgentVersion('worker', 'worker-v1').name).toBe(
        'Custom worker',
      );
    } finally {
      backup.close();
    }
    const protectedPath = join(directory, 'existing.txt');
    writeFileSync(protectedPath, 'keep');
    await expect(backupDatabase(context, protectedPath)).rejects.toThrow();
    expect(readFileSync(protectedPath, 'utf8')).toBe('keep');
  });

  it('rejects asynchronous transactions before invoking their callback', () => {
    let called = false;
    expect(() =>
      context.transaction(async () => {
        called = true;
      }),
    ).toThrow('synchronous');
    expect(called).toBe(false);
  });
});
