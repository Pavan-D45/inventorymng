/**
 * Application errors.
 *
 * Services throw an AppError when a business rule is broken. The error
 * handler turns it into a JSON response with the right HTTP status. Any other
 * error is treated as a bug: logged in full, answered with a generic 500.
 */

export class AppError extends Error {
  constructor(
    /** HTTP status code to send. */
    public readonly status: number,
    /** Stable machine-readable code, e.g. INSUFFICIENT_STOCK. */
    public readonly code: string,
    message: string,
    /** Extra data for the client, e.g. which fields are invalid. */
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

// Helpers for the common cases, so services read like the rules they enforce:
//   throw notFound('Product not found')
export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'BAD_REQUEST', message, details);

export const unauthorized = (message = 'Please log in') =>
  new AppError(401, 'UNAUTHORIZED', message);

export const forbidden = (message = 'You do not have permission to do this') =>
  new AppError(403, 'FORBIDDEN', message);

export const notFound = (message = 'Not found') => new AppError(404, 'NOT_FOUND', message);

/** The request is valid but conflicts with current data (duplicate, wrong state). */
export const conflict = (code: string, message: string, details?: unknown) =>
  new AppError(409, code, message, details);

/** A business rule refused the request, e.g. not enough stock. */
export const unprocessable = (code: string, message: string, details?: unknown) =>
  new AppError(422, code, message, details);

// ---- Authentication errors (stage 6) ----

/** One message for unknown login, wrong password and inactive account, so an
 *  attacker cannot learn which logins exist (docs/stage-02-design.md 5.1). */
export const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Login or password is incorrect');

/** Too many wrong passwords; try again after `retryAfterSeconds`. */
export const accountLocked = (retryAfterSeconds: number) =>
  new AppError(429, 'ACCOUNT_LOCKED', 'Too many failed attempts. Please try again later.', {
    retryAfterSeconds,
  });

/** The user must set a new password before doing anything else. */
export const passwordChangeRequired = () =>
  new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'You must change your password first');
