/**
 * Route guards.
 *
 *   router.get('/x', authenticate(), requireRole('ADMIN'), handler)
 *
 * authenticate() answers "who are you?"; requireRole() answers "may you do
 * this?". The first failure is 401, the second 403.
 */
import type { RequestHandler } from 'express';
import { forbidden, passwordChangeRequired, unauthorized } from '../../lib/errors.js';
import type { AuthContext } from './auth.types.js';
import { resolveToken } from './auth.service.js';

interface AuthenticateOptions {
  /**
   * After an admin reset the user may only change their password. Routes that
   * must stay reachable in that state (/me, /change-password) set this.
   */
  allowPasswordChangePending?: boolean;
}

export function authenticate(options: AuthenticateOptions = {}): RequestHandler {
  return async (req, _res, next) => {
    const header = req.headers.authorization;
    const match = header ? /^Bearer (\S+)$/.exec(header) : null;
    if (!match?.[1]) throw unauthorized();

    const auth = await resolveToken(match[1]);
    if (!auth) throw unauthorized('Your session is no longer valid. Please log in again.');

    if (auth.mustChangePassword && !options.allowPasswordChangePending) {
      throw passwordChangeRequired();
    }

    req.auth = auth;
    next();
  };
}

export function requireRole(...roles: AuthContext['role'][]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) throw unauthorized();
    if (!roles.includes(req.auth.role)) throw forbidden();
    next();
  };
}
