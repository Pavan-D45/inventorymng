/** /api/v1/categories: anyone signed in may read; only an admin may change. */
import { Router } from 'express';
import { authenticate, requireRole } from '../auth/auth.middleware.js';
import * as controller from './category.controller.js';

export const categoryRouter = Router();

categoryRouter.use(authenticate());

categoryRouter.get('/', controller.list);
categoryRouter.post('/', requireRole('ADMIN'), controller.create);
categoryRouter.patch('/:id', requireRole('ADMIN'), controller.update);
