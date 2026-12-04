import { fileURLToPath } from 'node:url';

import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

const loopbackHosts = ['127.0.0.1', 'localhost', '::1'] as const;

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.enum(loopbackHosts).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  SWARM_DATABASE_PATH: z.string().trim().min(1).default('.swarm/studio.sqlite'),
  SWARM_EXECUTION_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(4),
  SWARM_EXECUTION_LEASE_MS: z.coerce.number().int().min(1000).max(300_000).default(30_000),
  WEB_ORIGIN: z
    .string()
    .default('http://127.0.0.1:5173')
    .refine((value) => {
      try {
        const url = new URL(value);
        return (
          url.protocol === 'http:' &&
          ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
          url.origin === value
        );
      } catch {
        return false;
      }
    }, 'Expected a loopback HTTP origin without a path'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type ServerConfig = z.infer<typeof environmentSchema>;

export function parseEnvironment(environment: Record<string, string | undefined>): ServerConfig {
  const result = environmentSchema.safeParse(environment);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    // Never include rejected values: future environment settings may contain credentials.
    throw new Error(`Invalid environment configuration: ${fields.join(', ')}`);
  }
  return result.data;
}

export function loadEnvironment(): ServerConfig {
  // Resolve relative to this module so root and package commands load the same file.
  loadDotenv({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });
  return parseEnvironment(process.env);
}
