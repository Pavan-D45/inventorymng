import { z } from 'zod';

const name = z.string().trim().min(1, 'Name is required').max(80, 'Name is too long');

export const createCategoryBody = z.object({ name });

export const updateCategoryBody = z
  .object({ name: name.optional(), isActive: z.boolean().optional() })
  .refine((b) => b.name !== undefined || b.isActive !== undefined, {
    message: 'Send at least one field to change',
  });

export const listCategoriesQuery = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
});

export type CreateCategoryBody = z.infer<typeof createCategoryBody>;
export type UpdateCategoryBody = z.infer<typeof updateCategoryBody>;
export type ListCategoriesQuery = z.infer<typeof listCategoriesQuery>;
