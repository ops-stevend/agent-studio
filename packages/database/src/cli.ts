import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { config as loadDotenv } from 'dotenv';
import { backupDatabase } from './backup.js';
import { openDatabase } from './connection.js';

async function main() {
  const command = process.argv[2];
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  loadDotenv({ path: resolve(root, '.env'), quiet: true });
  const path = resolve(root, process.env.SWARM_DATABASE_PATH ?? '.swarm/studio.sqlite');
  if (command !== 'migrate' && command !== 'backup')
    throw new Error('Use migrate or backup <destination>');
  if (command === 'backup' && !process.argv[3]) throw new Error('Backup destination is required');
  if (command === 'backup' && !existsSync(path)) throw new Error('Backup source does not exist');
  const context = openDatabase(path, { migrate: command === 'migrate' });
  try {
    if (command === 'backup') {
      const destination = await backupDatabase(context, resolve(root, process.argv[3]!));
      console.log(`Backup created: ${destination}`);
    } else console.log('Database migrations are current');
  } finally {
    context.close();
  }
}

void main().catch(() => {
  console.error(
    'Database operation failed. Check command, permissions, migration compatibility, and destination. Existing backup files are never overwritten.',
  );
  process.exitCode = 1;
});
