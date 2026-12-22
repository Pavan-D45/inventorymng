/** /api/v1/allocations: admin only. Saved allocations cannot be edited (BR-13); they can be cancelled. */
import { Router } from 'express';
import { authenticate, requireRole } from '../auth/auth.middleware.js';
import * as controller from './allocation.controller.js';

export const allocationRouter = Router();

allocationRouter.use(authenticate(), requireRole('ADMIN'));

allocationRouter.post('/', controller.create);
allocationRouter.get('/', controller.list);
allocationRouter.get('/:id', controller.getOne);
allocationRouter.post('/:id/cancel', controller.cancel);
