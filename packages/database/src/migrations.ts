import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';

const defaultDirectory = fileURLToPath(new URL('../migrations/', import.meta.url));

export function migrateDatabase(sqlite: Database.Database, directory = defaultDirectory): string[] {
  sqlite.exec(
    'CREATE TABLE IF NOT EXISTS _swarm_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)',
  );
  const files = readdirSync(directory)
    .filter((name) => /^\d{4}_[a-zA-Z0-9_-]+\.sql$/.test(name))
    .sort();
  if (!files.length) throw new Error('No database migrations found');
  const applied = sqlite
    .prepare('SELECT name, checksum FROM _swarm_migrations ORDER BY name')
    .all() as { name: string; checksum: string }[];
  if (applied.some((migration) => !files.includes(migration.name)))
    throw new Error('Database has migrations unavailable in this application version');
  const migrations = files.map((name) => {
    const sql = readFileSync(join(directory, name), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const previous = applied.find((migration) => migration.name === name);
    if (previous && previous.checksum !== checksum)
      throw new Error(`Applied migration checksum changed: ${name}`);
    return { name, sql, checksum, applied: previous !== undefined };
  });
  const completed: string[] = [];
  for (const migration of migrations) {
    if (migration.applied) continue;
    sqlite
      .transaction(() => {
        // Recheck after obtaining the write lock: another process may have migrated.
        const previous = sqlite
          .prepare('SELECT checksum FROM _swarm_migrations WHERE name = ?')
          .get(migration.name) as { checksum: string } | undefined;
        if (previous) {
          if (previous.checksum !== migration.checksum)
            throw new Error('Concurrent migration checksum conflict');
          return;
        }
        sqlite.exec(migration.sql);
        sqlite
          .prepare('INSERT INTO _swarm_migrations (name, checksum, applied_at) VALUES (?, ?, ?)')
          .run(migration.name, migration.checksum, new Date().toISOString());
        completed.push(migration.name);
      })
      .immediate();
  }
  return completed;
}
