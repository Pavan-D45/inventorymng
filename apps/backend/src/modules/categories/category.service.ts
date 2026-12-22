/**
 * Category rules (US-05):
 *  - names are unique ignoring capital letters (the database enforces it)
 *  - a category with ACTIVE products cannot be deactivated
 */
import type { CategoryDto } from '@em/shared';
import { prisma } from '../../config/prisma.js';
import { isUniqueViolation } from '../../lib/db-errors.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import type {
  CreateCategoryBody,
  ListCategoriesQuery,
  UpdateCategoryBody,
} from './category.schema.js';

const withCount = {
  _count: { select: { products: { where: { status: 'ACTIVE' as const } } } },
};

type Row = { id: string; name: string; isActive: boolean; _count: { products: number } };

const toDto = (c: Row): CategoryDto => ({
  id: c.id,
  name: c.name,
  isActive: c.isActive,
  activeProductCount: c._count.products,
});

const duplicate = (name: string) =>
  conflict('DUPLICATE', `A category named "${name}" already exists`);

export async function listCategories(query: ListCategoriesQuery) {
  const rows = await prisma.category.findMany({
    where: query.status ? { isActive: query.status === 'ACTIVE' } : {},
    orderBy: { name: 'asc' },
    include: withCount,
  });
  return { items: rows.map(toDto) };
}

export async function createCategory(body: CreateCategoryBody): Promise<CategoryDto> {
  try {
    return toDto(await prisma.category.create({ data: { name: body.name }, include: withCount }));
  } catch (err) {
    if (isUniqueViolation(err)) throw duplicate(body.name);
    throw err;
  }
}

export async function updateCategory(id: string, body: UpdateCategoryBody): Promise<CategoryDto> {
  try {
    return await prisma.$transaction(async (tx) => {
      // Lock this category row until we finish. A product being added to it at
      // this moment waits, so "no active products" cannot become untrue between
      // our check and our update.
      const locked = await tx.$queryRaw<{ is_active: boolean }[]>`
        SELECT is_active FROM categories WHERE id = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('Category not found');

      if (body.isActive === false) {
        const active = await tx.product.count({ where: { categoryId: id, status: 'ACTIVE' } });
        if (active > 0) {
          throw unprocessable(
            'CATEGORY_HAS_ACTIVE_PRODUCTS',
            `This category still has ${active} active product${active === 1 ? '' : 's'}. Move or deactivate them first.`,
            { activeProductCount: active },
          );
        }
      }

      const updated = await tx.category.update({
        where: { id },
        data: {
          ...(body.name !== undefined && { name: body.name }),
          ...(body.isActive !== undefined && { isActive: body.isActive }),
        },
        include: withCount,
      });
      return toDto(updated);
    });
  } catch (err) {
    if (isUniqueViolation(err) && body.name) throw duplicate(body.name);
    throw err;
  }
}
