export class RuntimeExecutionError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly outcome: 'known' | 'uncertain';
  constructor(
    message: string,
    options: { code: string; retryable: boolean; outcome: 'known' | 'uncertain' },
  ) {
    super(message);
    this.name = 'RuntimeExecutionError';
    this.code = options.code;
    this.retryable = options.retryable;
    this.outcome = options.outcome;
  }
}
