import { mkdirSync, chmodSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

import { ValidationError } from './errors.js';
import { migrateDatabase } from './migrations.js';
import * as schema from './schema.js';

export interface DatabaseContext {
  db: BetterSQLite3Database<typeof schema>;
  sqlite: Database.Database;
  path: string;
  transaction<T>(fn: () => T): T;
  close(): void;
}

export function openDatabase(path: string, options: { migrate?: boolean } = {}): DatabaseContext {
  if (!path.trim()) throw new ValidationError('Database path is required');
  const filename = path === ':memory:' ? path : resolve(path);
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const sqlite = new Database(filename);
  try {
    if (filename !== ':memory:') chmodSync(filename, 0o600);
    sqlite.pragma('foreign_keys = ON');
    // REPLACE performs an implicit DELETE; it must still invoke immutable-history triggers.
    sqlite.pragma('recursive_triggers = ON');
    sqlite.pragma('busy_timeout = 5000');
    if (filename !== ':memory:') sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('synchronous = FULL');
    if (options.migrate !== false) migrateDatabase(sqlite);
    const db = drizzle(sqlite, { schema });
    return {
      db,
      sqlite,
      path: filename,
      transaction<T>(fn: () => T): T {
        if (Object.prototype.toString.call(fn) === '[object AsyncFunction]')
          throw new ValidationError('Database transactions must be synchronous');
        return sqlite
          .transaction(() => {
            const result = fn();
            if (
              result !== null &&
              (typeof result === 'object' || typeof result === 'function') &&
              'then' in result &&
              typeof result.then === 'function'
            )
              throw new ValidationError('Database transactions cannot return a Promise');
            return result;
          })
          .immediate();
      },
      close() {
        if (sqlite.open) sqlite.close();
      },
    };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}
