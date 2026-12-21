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

export const v1Router = Router();

// Added in later stages (see docs/ROADMAP.md):
// v1Router.use('/auth', authRouter);              Stage 6
// v1Router.use('/categories', categoryRouter);    Stage 7
// v1Router.use('/products', productRouter);       Stage 7
// v1Router.use('/employees', employeeRouter);     Stage 8
// v1Router.use('/inventory', inventoryRouter);    Stage 9
// v1Router.use('/allocations', allocationRouter); Stage 10
// v1Router.use('/returns', returnRouter);         Stage 11
