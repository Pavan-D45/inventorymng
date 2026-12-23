/** /api/v1/returns: admin only. A saved return cannot be edited or deleted (BR-13). */
import { Router } from 'express';
import { authenticate, requireRole } from '../auth/auth.middleware.js';
import * as controller from './return.controller.js';

export const returnRouter = Router();

returnRouter.use(authenticate(), requireRole('ADMIN'));

returnRouter.post('/', controller.create);
returnRouter.get('/', controller.list);
returnRouter.get('/:id', controller.getOne);
