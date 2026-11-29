import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { openDatabase } from '@swarm-studio/database';

import { buildApp } from './app.js';
import { loadEnvironment } from './config.js';

async function start() {
  const config = loadEnvironment();
  const database = openDatabase(
    resolve(fileURLToPath(new URL('../../../', import.meta.url)), config.SWARM_DATABASE_PATH),
  );
  try {
    const app = await buildApp({
      database,
      config,
      ...(config.NODE_ENV === 'production'
        ? { staticRoot: fileURLToPath(new URL('../../web/dist', import.meta.url)) }
        : {}),
    });

    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        void app.close().catch(() => {
          process.exitCode = 1;
        });
      });
    }
    await app.listen({ host: config.HOST, port: config.PORT });
  } catch (error) {
    database.close();
    throw error;
  }
}

void start().catch(() => {
  // Do not expose environment values or underlying startup errors in logs.
  console.error(
    'Swarm Studio could not start. Check configuration, build output, and port availability.',
  );
  process.exitCode = 1;
});
