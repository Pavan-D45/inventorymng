import { PaymentMethod } from '@em/shared';
import { z } from 'zod';
import { pagingQuery } from '../../lib/pagination.js';
import { dateOnly } from '../../lib/validation.js';

const method = z.enum(PaymentMethod, 'Choose how the customer paid');

export const createSaleBody = z.object({
  productId: z.uuid(),
  quantity: z
    .number()
    .int('Quantity must be a whole number')
    .min(1, 'Quantity must be at least 1')
    .max(1_000_000),
  paymentMethod: method,
  /** The list price on the employee's screen. Sent back so we can detect a change. */
  priceSeen: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Price must be an amount'),
});

export const cancelSaleBody = z.object({
  reason: z.string().trim().min(1, 'A reason is required').max(300, 'Reason is too long'),
});

const period = {
  employeeId: z.uuid().optional(),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
};
const inOrder = (q: { from?: string | undefined; to?: string | undefined }) =>
  !q.from || !q.to || q.from <= q.to;
const wrongOrder = { path: ['to'], message: '"to" must not be before "from"' };

export const listSalesQuery = pagingQuery
  .extend({
    ...period,
    order: z.enum(['asc', 'desc']).default('desc'),
    paymentMethod: method.optional(),
  })
  .refine(inOrder, wrongOrder);

export const salesSummaryQuery = z.object(period).refine(inOrder, wrongOrder);

export type CreateSaleBody = z.infer<typeof createSaleBody>;
export type CancelSaleBody = z.infer<typeof cancelSaleBody>;
export type ListSalesQuery = z.infer<typeof listSalesQuery>;
export type SalesSummaryQuery = z.infer<typeof salesSummaryQuery>;
