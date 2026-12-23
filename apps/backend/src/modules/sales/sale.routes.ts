/** /api/v1/sales: admin only, reading only. Employees enter their sales at /me/sales. */
import { Router } from 'express';
import { authenticate, requireRole } from '../auth/auth.middleware.js';
import * as controller from './sale.controller.js';

export const saleRouter = Router();

saleRouter.use(authenticate(), requireRole('ADMIN'));

saleRouter.get('/', controller.list);
saleRouter.get('/summary', controller.summary);
