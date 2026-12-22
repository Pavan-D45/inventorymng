/** /api/v1/inventory: admin only. History is read-only: no PATCH/PUT/DELETE exist (BR-03). */
import { Router } from 'express';
import { authenticate, requireRole } from '../auth/auth.middleware.js';
import * as controller from './inventory.controller.js';

export const inventoryRouter = Router();

inventoryRouter.use(authenticate(), requireRole('ADMIN'));

inventoryRouter.post('/opening-stock', controller.openingStock);
inventoryRouter.post('/receipts', controller.receive);
inventoryRouter.post('/adjustments', controller.adjust);
inventoryRouter.get('/movements', controller.movements);
