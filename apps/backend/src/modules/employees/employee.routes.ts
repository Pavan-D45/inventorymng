/** /api/v1/employees: admin only. Employees see their own data through /me (Stage 12). */
import { Router } from 'express';
import { authenticate, requireRole } from '../auth/auth.middleware.js';
import * as controller from './employee.controller.js';

export const employeeRouter = Router();

employeeRouter.use(authenticate(), requireRole('ADMIN'));

employeeRouter.get('/', controller.list);
employeeRouter.post('/', controller.create);
employeeRouter.get('/:id', controller.getOne);
employeeRouter.patch('/:id', controller.update);
employeeRouter.get('/:id/stock', controller.getStock);
employeeRouter.post('/:id/login', controller.createLogin);
employeeRouter.post('/:id/reset-password', controller.resetPassword);
