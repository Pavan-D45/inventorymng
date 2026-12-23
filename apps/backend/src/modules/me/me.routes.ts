/** /api/v1/me: employees only, always the signed-in employee's own data. Only sales can be changed. */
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
meRouter.get('/sales', controller.sales);
meRouter.get('/sales/summary', controller.salesSummary);
meRouter.post('/sales', controller.recordSale);
meRouter.post('/sales/:id/cancel', controller.cancelSale);
