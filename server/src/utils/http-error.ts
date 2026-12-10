/**
 * Error type for expected client-facing failures. The centralized error handler
 * reads `statusCode`/`code` and returns the standard JSON error shape. Messages
 * on these errors are safe to return to clients; unexpected errors stay generic.
 */
export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
  }
}
