import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import { parseEnvironment } from '../src/config.js';
import { createLogger } from '../src/logger.js';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];

async function makeApp(environment: Record<string, string> = {}) {
  const app = await buildApp({ config: parseEnvironment({ LOG_LEVEL: 'silent', ...environment }) });
  apps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('health API and local browser boundary', () => {
  it('reports actual service reachability without promising unimplemented services', async () => {
    const app = await makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: 'ok',
      service: 'swarm-studio',
      timestamp: expect.any(String),
    });
    expect(Number.isNaN(Date.parse((response.json() as { timestamp: string }).timestamp))).toBe(
      false,
    );
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('allows the exact development origin and preflight', async () => {
    const app = await makeApp();
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/api/health',
      headers: { origin: 'http://127.0.0.1:5173', 'access-control-request-method': 'GET' },
    });
    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
    expect(response.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it.each(['https://evil.example', 'null', 'http://127.0.0.1:51730', 'http://localhost:5173'])(
    'rejects unapproved browser origin %s',
    async (origin) => {
      const app = await makeApp();
      const response = await app.inject({ method: 'GET', url: '/api/health', headers: { origin } });
      expect(response.statusCode).toBe(403);
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    },
  );

  it('rejects rebinding hosts and ignores forwarded host headers', async () => {
    const app = await makeApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host: 'evil.example:3001', 'x-forwarded-host': 'localhost:3001' },
    });
    expect(response.statusCode).toBe(403);
  });

  it('rejects originless cross-site browser requests', async () => {
    const app = await makeApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(response.statusCode).toBe(403);
  });

  it('accepts same-origin production and denies the development origin', async () => {
    const app = await makeApp({ NODE_ENV: 'production' });
    const allowed = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host: '127.0.0.1:3001', origin: 'http://127.0.0.1:3001' },
    });
    const rejected = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'http://127.0.0.1:5173' },
    });
    expect(allowed.statusCode).toBe(200);
    expect(rejected.statusCode).toBe(403);
  });

  it('serves built frontend files while preserving API 404s', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'swarm-web-'));
    try {
      await writeFile(join(directory, 'index.html'), '<!doctype html><title>Swarm Studio</title>');
      const app = await buildApp({
        config: parseEnvironment({ LOG_LEVEL: 'silent' }),
        staticRoot: directory,
      });
      apps.push(app);
      const page = await app.inject({ method: 'GET', url: '/' });
      expect(page.statusCode).toBe(200);
      expect(page.headers['content-type']).toContain('text/html');
      expect((await app.inject({ method: 'GET', url: '/api/missing' })).statusCode).toBe(404);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('environment validation', () => {
  it('defaults to credential-free loopback operation', () => {
    expect(parseEnvironment({})).toMatchObject({
      HOST: '127.0.0.1',
      PORT: 3001,
      WEB_ORIGIN: 'http://127.0.0.1:5173',
    });
  });

  it.each([
    { PORT: '0' },
    { PORT: '65536' },
    { PORT: 'abc' },
    { HOST: '0.0.0.0' },
    { WEB_ORIGIN: '*' },
    { WEB_ORIGIN: 'https://evil.example' },
    { WEB_ORIGIN: 'http://localhost:5173/path' },
    { NODE_ENV: 'invalid' },
  ])('rejects unsafe or invalid configuration %j', (environment) => {
    expect(() => parseEnvironment(environment)).toThrow('Invalid environment configuration');
  });

  it('never echoes rejected values in validation errors', () => {
    expect(() => parseEnvironment({ PORT: 'secret-value' })).toThrow(
      'Invalid environment configuration: PORT',
    );
  });
});

describe('structured logging', () => {
  it('redacts structured secrets and omits sensitive request material', async () => {
    let output = '';
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        output += chunk.toString();
        callback();
      },
    });
    const logger = createLogger('info', stream);
    logger.info(
      {
        token: 'root-secret',
        settings: { apiKey: 'nested-secret' },
        req: { headers: { authorization: 'header-secret' } },
      },
      'Redaction check',
    );
    const app = await buildApp({ config: parseEnvironment({}), logger });
    apps.push(app);
    await app.inject({
      method: 'GET',
      url: '/api/health?token=query-secret',
      headers: { authorization: 'bearer-secret', cookie: 'cookie-secret' },
    });
    await app.inject({ method: 'GET', url: '/api/missing?token=query-secret' });
    for (const secret of [
      'root-secret',
      'nested-secret',
      'header-secret',
      'query-secret',
      'bearer-secret',
      'cookie-secret',
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('[REDACTED]');
    expect(
      output
        .split('\n')
        .filter(Boolean)
        .every((line) => typeof JSON.parse(line) === 'object'),
    ).toBe(true);
  });
});
