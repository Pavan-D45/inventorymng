/** Request shapes for products. Money is accepted as "99.50" or 99.5 and
 *  checked as text, so floating-point rounding never enters the picture. */
import { z } from 'zod';
import { pagingQuery } from '../../lib/pagination.js';

export const priceInput = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .pipe(
    z
      .string()
      .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Price must be 0 or more, with at most 2 decimal places'),
  );

const name = z.string().trim().min(1, 'Name is required').max(120, 'Name is too long');
const lowStockLevel = z.number().int().min(0).max(1_000_000);
const productStatus = z.enum(['ACTIVE', 'INACTIVE']);

export const createProductBody = z.object({
  name,
  categoryId: z.uuid(),
  price: priceInput,
  lowStockLevel: lowStockLevel.default(0),
  /** Units already in the shop. Saved as an "opening stock" movement (US-15). */
  openingStock: z.number().int().min(0).max(1_000_000).default(0),
});

export const updateProductBody = z
  .object({
    name: name.optional(),
    categoryId: z.uuid().optional(),
    price: priceInput.optional(),
    lowStockLevel: lowStockLevel.optional(),
    status: productStatus.optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: 'Send at least one field to change',
  });

export const listProductsQuery = pagingQuery.extend({
  q: z.string().trim().max(100).optional(),
  categoryId: z.uuid().optional(),
  status: productStatus.optional(),
  lowStock: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  // A whitelist: the sort field ends up in SQL, so it must never be free text.
  sort: z.enum(['name', 'price', 'createdAt']).default('name'),
});

export type CreateProductBody = z.infer<typeof createProductBody>;
export type UpdateProductBody = z.infer<typeof updateProductBody>;
export type ListProductsQuery = z.infer<typeof listProductsQuery>;
