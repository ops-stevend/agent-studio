import { z } from 'zod';

export const RuntimeFailureCategorySchema = z.enum([
  'authentication',
  'provider',
  'timeout',
  'rate_limit',
  'malformed_output',
  'context_limit',
  'cancelled',
  'unsupported',
  'session_invalid',
]);
export type RuntimeFailureCategory = z.infer<typeof RuntimeFailureCategorySchema>;
/** Safe normalized failure; raw provider responses and credentials must never be included. */
export class RuntimeExecutionError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly outcome: 'known' | 'uncertain';
  readonly category: RuntimeFailureCategory;
  constructor(
    message: string,
    options: {
      code: string;
      retryable: boolean;
      outcome: 'known' | 'uncertain';
      category?: RuntimeFailureCategory;
    },
  ) {
    super(message);
    this.name = 'RuntimeExecutionError';
    this.code = options.code;
    this.retryable = options.retryable;
    this.outcome = options.outcome;
    this.category = options.category ?? classifyRuntimeFailureCode(options.code);
  }
}
/** Classifies safe application codes only, never guesses from raw provider text. */
export function classifyRuntimeFailureCode(code: string): RuntimeFailureCategory {
  const normalized = code.toLowerCase().replace(/[.-]/g, '_');
  if (/auth|credential/.test(normalized)) return 'authentication';
  if (/timeout|timed_out/.test(normalized)) return 'timeout';
  if (/rate_limit/.test(normalized)) return 'rate_limit';
  if (/malformed|invalid_output|output_invalid/.test(normalized)) return 'malformed_output';
  if (/context_limit|context_length/.test(normalized)) return 'context_limit';
  if (/cancel|abort/.test(normalized)) return 'cancelled';
  if (/unsupported|capability/.test(normalized)) return 'unsupported';
  if (/session_invalid|session_expired|invalid_session|expired_session/.test(normalized))
    return 'session_invalid';
  return 'provider';
}
