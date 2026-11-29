export class ConflictError extends Error {
  override name = 'ConflictError';
}
export class NotFoundError extends Error {
  override name = 'NotFoundError';
}
export class ValidationError extends Error {
  override name = 'ValidationError';
}
