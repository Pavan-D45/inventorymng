import { z } from 'zod';
import { pagingQuery } from '../../lib/pagination.js';

const quantity = z
  .number()
  .int('Quantity must be a whole number')
  .min(1, 'Quantity must be at least 1')
  .max(1_000_000);

/** No product may appear twice in one entry (add the quantities instead). */
const noDuplicates = (lines: { productId: string }[]) =>
  new Set(lines.map((l) => l.productId)).size === lines.length;
const duplicateMessage = { message: 'Each product may appear only once per entry' };

const note = z
  .string()
  .trim()
  .max(300, 'Note is too long')
  .nullish()
  .transform((v) => (v ? v : null));

const line = z.object({ productId: z.uuid(), quantity });
const lineList = z
  .array(line)
  .min(1, 'Add at least one product')
  .max(200)
  .refine(noDuplicates, duplicateMessage);

export const stockEntryBody = z.object({ lines: lineList });

export const receiptBody = z.object({ lines: lineList, note });

export const adjustmentBody = z.object({
  lines: z
    .array(z.object({ productId: z.uuid(), direction: z.enum(['INCREASE', 'DECREASE']), quantity }))
    .min(1, 'Add at least one product')
    .max(200)
    .refine(noDuplicates, duplicateMessage),
  reason: z.string().trim().min(1, 'A reason is required').max(300, 'Reason is too long'),
});

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, 'That date does not exist');

export const movementsQuery = pagingQuery
  .extend({
    // History reads best newest first.
    order: z.enum(['asc', 'desc']).default('desc'),
    productId: z.uuid().optional(),
    employeeId: z.uuid().optional(),
    type: z
      .enum([
        'OPENING_STOCK',
        'STOCK_RECEIVED',
        'EMPLOYEE_ALLOCATION',
        'EMPLOYEE_RETURN',
        'EMPLOYEE_SALE',
        'STOCK_ADJUSTMENT',
      ])
      .optional(),
    from: dateOnly.optional(),
    to: dateOnly.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    path: ['to'],
    message: '"to" must not be before "from"',
  });

export type StockEntryBody = z.infer<typeof stockEntryBody>;
export type ReceiptBody = z.infer<typeof receiptBody>;
export type AdjustmentBody = z.infer<typeof adjustmentBody>;
export type MovementsQuery = z.infer<typeof movementsQuery>;
