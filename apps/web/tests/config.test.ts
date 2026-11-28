import { afterEach, describe, expect, it, vi } from 'vitest';

import configuration from '../vite.config.js';

afterEach(() => vi.unstubAllEnvs());

describe('development backend proxy', () => {
  it('follows backend address overrides', async () => {
    vi.stubEnv('HOST', '127.0.0.1');
    vi.stubEnv('PORT', '4317');
    const config = await configuration({ command: 'serve', mode: 'test' });
    expect(config.server?.proxy?.['/api']).toBe('http://127.0.0.1:4317');
  });

  it('formats an IPv6 loopback destination correctly', async () => {
    vi.stubEnv('HOST', '::1');
    vi.stubEnv('PORT', '4317');
    const config = await configuration({ command: 'serve', mode: 'test' });
    expect(config.server?.proxy?.['/api']).toBe('http://[::1]:4317');
  });

  it('rejects a non-loopback backend destination', () => {
    vi.stubEnv('HOST', 'example.com');
    expect(() => configuration({ command: 'serve', mode: 'test' })).toThrow(
      'Invalid backend HOST or PORT configuration',
    );
  });
});
