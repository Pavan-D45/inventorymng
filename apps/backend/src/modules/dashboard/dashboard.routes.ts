/** /api/v1/dashboard: admin only. */
import { Router } from 'express';
import { authenticate, requireRole } from '../auth/auth.middleware.js';
import * as controller from './dashboard.controller.js';

export const dashboardRouter = Router();

dashboardRouter.get('/', authenticate(), requireRole('ADMIN'), controller.show);
