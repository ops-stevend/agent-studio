// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HealthResponseSchema } from '@swarm-studio/shared';
import { apiRequest, ApiError } from '../src/lib/api.js';

afterEach(() => vi.unstubAllGlobals());

describe('validated API client', () => {
  it('retains structured validation diagnostics while rejecting malformed entries', async () => {
    const diagnostic = {
      severity: 'error',
      code: 'INVALID_SCHEMA',
      path: 'inputPorts.0.schema',
      message: 'Use a valid schema.',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid agent.',
              diagnostics: [diagnostic, null, { message: 'incomplete' }],
            },
          }),
          { status: 400 },
        ),
      ),
    );
    await expect(apiRequest('/api/agents/validate', HealthResponseSchema)).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      diagnostics: [diagnostic],
    });
  });
  it('returns real validated data and supplies cancellation and safe request defaults', async () => {
    const payload = {
      status: 'ok',
      service: 'swarm-studio',
      timestamp: '2026-11-28T20:00:00.000Z',
    };
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(payload)));
    vi.stubGlobal('fetch', fetcher);
    expect(await apiRequest('/api/health', HealthResponseSchema)).toEqual(payload);
    expect(fetcher).toHaveBeenCalledWith(
      '/api/health',
      expect.objectContaining({
        credentials: 'same-origin',
        cache: 'no-store',
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('rejects malformed successful responses instead of treating them as healthy', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify({ status: 'fake', secret: 'do-not-echo' }))),
    );
    await expect(apiRequest('/api/health', HealthResponseSchema)).rejects.toMatchObject({
      code: 'invalid_response',
      status: 200,
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not json')));
    await expect(apiRequest('/api/health', HealthResponseSchema)).rejects.toThrow(
      'unreadable response',
    );
  });

  it('preserves actionable conflict codes and normalizes earlier security errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: 'REVISION_CONFLICT',
              message: 'Settings changed. Reload and try again.',
            },
          }),
          { status: 409 },
        ),
      ),
    );
    await expect(apiRequest('/api/settings', HealthResponseSchema)).rejects.toMatchObject({
      name: 'ApiError',
      code: 'REVISION_CONFLICT',
      status: 409,
    });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: 'Origin is not allowed' }), { status: 403 }),
        ),
    );
    await expect(apiRequest('/api/settings', HealthResponseSchema)).rejects.toThrow(
      'Origin is not allowed',
    );
  });

  it('shows a useful network failure without exposing underlying exception details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('internal-secret-details')));
    try {
      await apiRequest('/api/health', HealthResponseSchema);
      throw new Error('Expected rejection');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).code).toBe('network_error');
      expect((error as Error).message).not.toContain('internal-secret-details');
    }
  });
});
