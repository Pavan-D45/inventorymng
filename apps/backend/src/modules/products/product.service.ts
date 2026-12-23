/**
 * Product rules (US-06 to US-09):
 *  - name unique ignoring capital letters; price >= 0 with 2 decimals
 *  - the category must exist and be active
 *  - a product with stock anywhere cannot be deactivated (BR-06)
 *  - a product with any history can be deactivated, never deleted (US-08)
 *  - employees see names and prices only (Q4, BR-15)
 *
 * Stock is never written here: only the inventory service (Stage 9) may
 * change balances (ADR-05). A new product's opening stock is handed to it.
 */
import type { Paginated, ProductDetailDto, ProductDto, ProductPublicDto } from '@em/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../config/prisma.js';
import { isForeignKeyViolation, isUniqueViolation } from '../../lib/db-errors.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { escapeLike } from '../../lib/validation.js';
import type { AuthContext } from '../auth/auth.types.js';
import { openNewProduct } from '../inventory/intake.service.js';
import type { CreateProductBody, ListProductsQuery, UpdateProductBody } from './product.schema.js';

type Tx = Prisma.TransactionClient;

const include = { category: { select: { id: true, name: true } } } as const;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof include }>;

const duplicate = (name: string) =>
  conflict('DUPLICATE', `A product named "${name}" already exists`);

function toDto(p: ProductRow, shopStock: number, employeeStock: number): ProductDto {
  return {
    id: p.id,
    name: p.name,
    price: p.price.toFixed(2),
    lowStockLevel: p.lowStockLevel,
    status: p.status,
    category: p.category,
    shopStock,
    employeeStock,
    isLowStock: shopStock <= p.lowStockLevel,
  };
}

/** Units in the shop and with employees, from the balances table. */
async function stockOf(db: Tx | typeof prisma, productId: string) {
  const rows = await db.inventoryBalance.groupBy({
    by: ['location'],
    where: { productId },
    _sum: { quantity: true },
  });
  const sum = (loc: string) => rows.find((r) => r.location === loc)?._sum.quantity ?? 0;
  return { shop: sum('SHOP'), employees: sum('EMPLOYEE') };
}

/**
 * Locks the category row in "share" mode: many products may use it at once,
 * but nobody can deactivate it until we finish. Then checks it is usable.
 */
async function requireActiveCategory(tx: Tx, categoryId: string) {
  const rows = await tx.$queryRaw<{ is_active: boolean }[]>`
    SELECT is_active FROM categories WHERE id = ${categoryId}::uuid FOR SHARE`;
  if (rows.length === 0) {
    throw unprocessable('CATEGORY_NOT_FOUND', 'The chosen category does not exist');
  }
  if (!rows[0]?.is_active) {
    throw unprocessable('CATEGORY_INACTIVE', 'The chosen category is inactive');
  }
}

// ---------------------------------------------------------------- list

interface ListRow {
  id: string;
  name: string;
  price: string;
  low_stock_level: number;
  status: 'ACTIVE' | 'INACTIVE';
  category_id: string;
  category_name: string;
  shop_stock: number;
  employee_stock: number;
}

const SORT_COLUMN = { name: 'p.name', price: 'p.price', createdAt: 'p.created_at' } as const;

export async function listProducts(
  auth: AuthContext,
  query: ListProductsQuery,
): Promise<Paginated<ProductDto | ProductPublicDto>> {
  const isAdmin = auth.role === 'ADMIN';
  const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];

  // Employees only ever see active products, and cannot filter by stock.
  const status = isAdmin ? query.status : 'ACTIVE';
  if (status) conditions.push(Prisma.sql`p.status = ${status}::"ProductStatus"`);
  if (query.categoryId) conditions.push(Prisma.sql`p.category_id = ${query.categoryId}::uuid`);
  if (query.q) {
    conditions.push(Prisma.sql`p.name ILIKE ${`%${escapeLike(query.q)}%`} ESCAPE '\\'`);
  }
  if (isAdmin && query.lowStock) {
    conditions.push(Prisma.sql`COALESCE(s.shop, 0) <= p.low_stock_level`);
  }
  const where = Prisma.join(conditions, ' AND ');

  const from = Prisma.sql`
    FROM products p
    JOIN categories c ON c.id = p.category_id
    LEFT JOIN (
      SELECT product_id,
             SUM(quantity) FILTER (WHERE location = 'SHOP')     AS shop,
             SUM(quantity) FILTER (WHERE location = 'EMPLOYEE') AS emp
        FROM inventory_balances
       GROUP BY product_id
    ) s ON s.product_id = p.id
    WHERE ${where}`;

  const direction = Prisma.raw(query.order === 'desc' ? 'DESC' : 'ASC');
  const orderBy = Prisma.raw(SORT_COLUMN[query.sort]); // whitelisted by zod
  const offset = (query.page - 1) * query.pageSize;

  const [rows, count] = await Promise.all([
    prisma.$queryRaw<ListRow[]>`
      SELECT p.id, p.name, p.price::text AS price, p.low_stock_level, p.status::text AS status,
             p.category_id, c.name AS category_name,
             COALESCE(s.shop, 0)::int AS shop_stock, COALESCE(s.emp, 0)::int AS employee_stock
      ${from}
      ORDER BY ${orderBy} ${direction}, p.id
      LIMIT ${query.pageSize} OFFSET ${offset}`,
    prisma.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total ${from}`,
  ]);

  const items = rows.map((r) => {
    const category = { id: r.category_id, name: r.category_name };
    if (!isAdmin) return { id: r.id, name: r.name, price: r.price, category };
    return {
      id: r.id,
      name: r.name,
      price: r.price,
      lowStockLevel: r.low_stock_level,
      status: r.status,
      category,
      shopStock: r.shop_stock,
      employeeStock: r.employee_stock,
      isLowStock: r.shop_stock <= r.low_stock_level,
    };
  });

  return { items, page: query.page, pageSize: query.pageSize, total: count[0]?.total ?? 0 };
}

// ---------------------------------------------------------------- one

export async function getProduct(id: string): Promise<ProductDetailDto> {
  const product = await prisma.product.findUnique({ where: { id }, include });
  if (!product) throw notFound('Product not found');

  const balances = await prisma.inventoryBalance.findMany({
    where: { productId: id, location: 'EMPLOYEE', quantity: { gt: 0 } },
    include: { employee: { select: { id: true, code: true, fullName: true } } },
    orderBy: { employee: { fullName: 'asc' } },
  });
  const stock = await stockOf(prisma, id);

  return {
    ...toDto(product, stock.shop, stock.employees),
    heldBy: balances.flatMap((b) =>
      b.employee
        ? [
            {
              employeeId: b.employee.id,
              code: b.employee.code,
              fullName: b.employee.fullName,
              quantity: b.quantity,
            },
          ]
        : [],
    ),
  };
}

// ---------------------------------------------------------------- create

/** The product and its opening stock are saved together, or not at all. */
export async function createProduct(body: CreateProductBody, userId: string): Promise<ProductDto> {
  try {
    const product = await prisma.$transaction(async (tx) => {
      await requireActiveCategory(tx, body.categoryId);
      const created = await tx.product.create({
        data: {
          name: body.name,
          categoryId: body.categoryId,
          price: body.price,
          lowStockLevel: body.lowStockLevel,
        },
        include,
      });
      if (body.openingStock > 0) await openNewProduct(tx, created.id, body.openingStock, userId);
      return created;
    });
    return toDto(product, body.openingStock, 0);
  } catch (err) {
    if (isUniqueViolation(err)) throw duplicate(body.name);
    throw err;
  }
}

// ---------------------------------------------------------------- update

export async function updateProduct(id: string, body: UpdateProductBody): Promise<ProductDto> {
  try {
    return await prisma.$transaction(async (tx) => {
      // Lock the product row so stock cannot appear while we decide to deactivate.
      const locked = await tx.$queryRaw<{ category_id: string; status: string }[]>`
        SELECT category_id, status::text AS status FROM products WHERE id = ${id}::uuid FOR UPDATE`;
      const current = locked[0];
      if (!current) throw notFound('Product not found');

      const targetCategory = body.categoryId ?? current.category_id;
      const becomesActive = body.status === 'ACTIVE' ? current.status !== 'ACTIVE' : false;
      if (body.categoryId !== undefined || becomesActive) {
        await requireActiveCategory(tx, targetCategory);
      }

      if (body.status === 'INACTIVE' && current.status !== 'INACTIVE') {
        const stock = await stockOf(tx, id);
        if (stock.shop + stock.employees > 0) {
          throw unprocessable(
            'PRODUCT_HAS_STOCK',
            'This product still has stock in the shop or with employees, so it cannot be deactivated.',
            { shopStock: stock.shop, employeeStock: stock.employees },
          );
        }
      }

      const updated = await tx.product.update({
        where: { id },
        data: {
          ...(body.name !== undefined && { name: body.name }),
          ...(body.categoryId !== undefined && { categoryId: body.categoryId }),
          ...(body.price !== undefined && { price: body.price }),
          ...(body.lowStockLevel !== undefined && { lowStockLevel: body.lowStockLevel }),
          ...(body.status !== undefined && { status: body.status }),
        },
        include,
      });
      const stock = await stockOf(tx, id);
      return toDto(updated, stock.shop, stock.employees);
    });
  } catch (err) {
    if (isUniqueViolation(err) && body.name) throw duplicate(body.name);
    throw err;
  }
}

// ---------------------------------------------------------------- delete

export async function deleteProduct(id: string): Promise<void> {
  const inUse = () =>
    conflict(
      'IN_USE',
      'This product has stock history, so it cannot be deleted. Deactivate it instead.',
    );
  try {
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM products WHERE id = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw notFound('Product not found');

      // One after another: a transaction has a single connection.
      const movements = await tx.stockMovement.count({ where: { productId: id } });
      const allocations = await tx.stockAllocationItem.count({ where: { productId: id } });
      const returns = await tx.stockReturnItem.count({ where: { productId: id } });
      if (movements + allocations + returns > 0) throw inUse();

      // No history means no balance rows either: only the inventory service
      // creates them (ADR-05), and it always writes a movement. If a stray row
      // existed, the foreign key would refuse the delete below.
      await tx.product.delete({ where: { id } });
    });
  } catch (err) {
    // The database's own foreign keys are the last line of defence.
    if (isForeignKeyViolation(err)) throw inUse();
    throw err;
  }
}
