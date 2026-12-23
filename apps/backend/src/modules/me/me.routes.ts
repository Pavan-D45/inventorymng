/** /api/v1/me: employees only, read-only, always the signed-in employee's own data. */
import { Router } from 'express';
import { authenticate, requireRole } from '../auth/auth.middleware.js';
import * as controller from './me.controller.js';

export const meRouter = Router();

meRouter.use(authenticate(), requireRole('EMPLOYEE'));

meRouter.get('/profile', controller.profile);
meRouter.get('/stock', controller.stock);
meRouter.get('/allocations', controller.allocations);
meRouter.get('/allocations/:id', controller.allocation);
meRouter.get('/returns', controller.returns);
meRouter.get('/returns/:id', controller.oneReturn);
