/**
 * /api/v1/auth: the only routes that need no token (login) plus the ones
 * every signed-in user may use.
 */
import { Router } from 'express';
import { authenticate } from './auth.middleware.js';
import * as controller from './auth.controller.js';

export const authRouter = Router();

authRouter.post('/login', controller.login);

// Reachable even while a password change is still pending.
const pendingOk = authenticate({ allowPasswordChangePending: true });
authRouter.get('/me', pendingOk, controller.me);
authRouter.post('/change-password', pendingOk, controller.changePassword);
authRouter.post('/logout', pendingOk, controller.logout);
authRouter.post('/logout-all', pendingOk, controller.logoutAll);
