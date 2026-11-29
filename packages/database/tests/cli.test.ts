import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { afterEach, expect, it } from 'vitest';
import { openDatabase } from '../src/connection.js';

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

it('uses root .env for actual CLI migrations/backups and refuses a missing source', () => {
  const root = mkdtempSync(join(tmpdir(), 'swarm-cli-'));
  directories.push(root);
  const packageRoot = fileURLToPath(new URL('../', import.meta.url));
  const copiedPackage = join(root, 'packages/database');
  mkdirSync(copiedPackage, { recursive: true });
  for (const name of ['dist', 'migrations', 'package.json'])
    cpSync(join(packageRoot, name), join(copiedPackage, name), { recursive: true });
  symlinkSync(join(packageRoot, 'node_modules'), join(copiedPackage, 'node_modules'), 'dir');
  writeFileSync(join(root, '.env'), 'SWARM_DATABASE_PATH=data/custom.sqlite\n');
  const environment = { ...process.env };
  delete environment.SWARM_DATABASE_PATH;
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, [join(copiedPackage, 'dist/cli.js'), ...args], {
      cwd: copiedPackage,
      env: environment,
      encoding: 'utf8',
    });
  const migration = cli('migrate');
  expect(migration.status, migration.stderr).toBe(0);
  expect(existsSync(join(root, 'data/custom.sqlite'))).toBe(true);
  expect(existsSync(join(root, '.swarm/studio.sqlite'))).toBe(false);
  const original = openDatabase(join(root, 'data/custom.sqlite'));
  original.sqlite
    .prepare("INSERT INTO settings (key,value,updated_at) VALUES ('marker','{}',?)")
    .run(new Date().toISOString());
  original.close();
  const backupResult = cli('backup', 'backups/custom.sqlite');
  expect(backupResult.status, backupResult.stderr).toBe(0);
  const backup = openDatabase(join(root, 'backups/custom.sqlite'));
  try {
    expect(backup.sqlite.prepare("SELECT key FROM settings WHERE key = 'marker'").get()).toEqual({
      key: 'marker',
    });
  } finally {
    backup.close();
  }
  writeFileSync(join(root, '.env'), 'SWARM_DATABASE_PATH=data/missing.sqlite\n');
  expect(cli('backup', 'backups/missing.sqlite').status).toBe(1);
  expect(existsSync(join(root, 'data/missing.sqlite'))).toBe(false);
  expect(existsSync(join(root, 'backups/missing.sqlite'))).toBe(false);
});
