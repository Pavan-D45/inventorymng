/** /api/v1/products: the list is open to employees (names and prices only);
 *  everything else is admin-only. */
import { Router } from 'express';
import { authenticate, requireRole } from '../auth/auth.middleware.js';
import * as controller from './product.controller.js';

export const productRouter = Router();

productRouter.use(authenticate());

productRouter.get('/', controller.list);
productRouter.get('/:id', requireRole('ADMIN'), controller.getOne);
productRouter.post('/', requireRole('ADMIN'), controller.create);
productRouter.patch('/:id', requireRole('ADMIN'), controller.update);
productRouter.delete('/:id', requireRole('ADMIN'), controller.remove);
