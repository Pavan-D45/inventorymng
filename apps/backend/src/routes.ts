/**
 * Every business route, mounted under /api/v1 (ADR-06).
 *
 * Each module (products, employees, allocations...) exports its own Router.
 * Adding a module later = one import and one `use` line here.
 *
 * The health check is not here: it lives at /api/health, unversioned, and is
 * mounted in app.ts.
 */
import { Router } from 'express';
import { allocationRouter } from './modules/allocations/allocation.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { categoryRouter } from './modules/categories/category.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { employeeRouter } from './modules/employees/employee.routes.js';
import { inventoryRouter } from './modules/inventory/inventory.routes.js';
import { meRouter } from './modules/me/me.routes.js';
import { productRouter } from './modules/products/product.routes.js';
import { returnRouter } from './modules/returns/return.routes.js';
import { saleRouter } from './modules/sales/sale.routes.js';

export const v1Router = Router();

v1Router.use('/auth', authRouter);
v1Router.use('/categories', categoryRouter);
v1Router.use('/products', productRouter);
v1Router.use('/employees', employeeRouter);
v1Router.use('/inventory', inventoryRouter);
v1Router.use('/allocations', allocationRouter);
v1Router.use('/returns', returnRouter);
v1Router.use('/sales', saleRouter);
v1Router.use('/me', meRouter);
v1Router.use('/dashboard', dashboardRouter);
