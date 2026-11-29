import { openSync, closeSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import type { DatabaseContext } from './connection.js';
import { ValidationError } from './errors.js';

/** SQLite online backup includes committed WAL data; ordinary file copying does not. */
export async function backupDatabase(
  context: DatabaseContext,
  destination: string,
): Promise<string> {
  const path = resolve(destination);
  if (path === context.path) throw new ValidationError('Backup must use a different path');
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const reserved = openSync(path, 'wx', 0o600);
  closeSync(reserved);
  await context.sqlite.backup(path);
  return path;
}
