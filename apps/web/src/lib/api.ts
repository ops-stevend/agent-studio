import type { z } from 'zod';

export interface ApiDiagnostic {
  severity: 'error' | 'warning';
  code: string;
  path: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code = 'request_failed',
    public readonly diagnostics: ApiDiagnostic[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  options: {
    method?: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10_000);
  const abort = () => controller.abort();
  if (options.signal?.aborted) controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  try {
    const response = await fetch(path, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      ...(options.body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options.body) }),
    });
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new ApiError(
        'The server returned an unreadable response.',
        response.status,
        'invalid_response',
      );
    }
    if (!response.ok) {
      let message = 'The request could not be completed.';
      let code = 'request_failed';
      let diagnostics: ApiDiagnostic[] = [];
      if (payload && typeof payload === 'object' && 'error' in payload) {
        if (typeof payload.error === 'string') message = payload.error;
        else if (payload.error && typeof payload.error === 'object') {
          if ('message' in payload.error && typeof payload.error.message === 'string')
            message = payload.error.message;
          if ('code' in payload.error && typeof payload.error.code === 'string')
            code = payload.error.code;
          if ('diagnostics' in payload.error && Array.isArray(payload.error.diagnostics)) {
            diagnostics = payload.error.diagnostics.slice(0, 100).flatMap((item: unknown) => {
              if (!item || typeof item !== 'object') return [];
              const value = item as Record<string, unknown>;
              if (
                (value.severity !== 'error' && value.severity !== 'warning') ||
                typeof value.code !== 'string' ||
                typeof value.path !== 'string' ||
                typeof value.message !== 'string'
              )
                return [];
              return [
                {
                  severity: value.severity,
                  code: value.code,
                  path: value.path,
                  message: value.message,
                },
              ];
            });
          }
        }
      }
      throw new ApiError(message, response.status, code, diagnostics);
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success)
      throw new ApiError(
        'The server returned unexpected data. Reload or retry the request.',
        response.status,
        'invalid_response',
      );
    return parsed.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (controller.signal.aborted)
      throw new ApiError(
        'The request was interrupted or timed out. Try again.',
        0,
        'request_interrupted',
      );
    throw new ApiError(
      'Unable to reach the local API. Check that the server is running.',
      0,
      'network_error',
    );
  } finally {
    window.clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }
}
