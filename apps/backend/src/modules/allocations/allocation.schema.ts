import { z } from 'zod';
import { pagingQuery } from '../../lib/pagination.js';
import { dateOnly } from '../../lib/validation.js';

const item = z.object({
  productId: z.uuid(),
  quantity: z
    .number()
    .int('Quantity must be a whole number')
    .min(1, 'Quantity must be at least 1')
    .max(1_000_000),
});

export const createAllocationBody = z.object({
  employeeId: z.uuid(),
  items: z
    .array(item)
    .min(1, 'Add at least one product')
    .max(200)
    .refine((l) => new Set(l.map((i) => i.productId)).size === l.length, {
      message: 'Each product may appear only once',
    }),
  notes: z
    .string()
    .trim()
    .max(300, 'Notes are too long')
    .nullish()
    .transform((v) => (v ? v : null)),
});

export const cancelAllocationBody = z.object({
  reason: z.string().trim().min(1, 'A reason is required').max(300, 'Reason is too long'),
});

export const listAllocationsQuery = pagingQuery
  .extend({
    order: z.enum(['asc', 'desc']).default('desc'),
    employeeId: z.uuid().optional(),
    status: z.enum(['COMPLETED', 'CANCELLED']).optional(),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    path: ['to'],
    message: '"to" must not be before "from"',
  });

export type CreateAllocationBody = z.infer<typeof createAllocationBody>;
export type CancelAllocationBody = z.infer<typeof cancelAllocationBody>;
export type ListAllocationsQuery = z.infer<typeof listAllocationsQuery>;
