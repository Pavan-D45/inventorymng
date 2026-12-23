import { z } from 'zod';
import { pagingQuery } from '../../lib/pagination.js';
import { dateOnly } from '../../lib/validation.js';

const item = z
  .object({
    productId: z.uuid(),
    /** What the admin's screen showed as held. Sent back so we can detect a change. */
    heldSeen: z.number().int('Held must be a whole number').min(1).max(1_000_000),
    unsold: z.number().int('Unsold must be a whole number').min(0, 'Unsold cannot be negative'),
  })
  .refine((i) => i.unsold <= i.heldSeen, {
    path: ['unsold'],
    message: 'Unsold cannot be more than the quantity held',
  });

export const createReturnBody = z.object({
  employeeId: z.uuid(),
  items: z
    .array(item)
    .min(1, 'List every product the employee holds')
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

export const listReturnsQuery = pagingQuery
  .extend({
    order: z.enum(['asc', 'desc']).default('desc'),
    employeeId: z.uuid().optional(),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    path: ['to'],
    message: '"to" must not be before "from"',
  });

export type CreateReturnBody = z.infer<typeof createReturnBody>;
export type ListReturnsQuery = z.infer<typeof listReturnsQuery>;
