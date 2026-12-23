/**
 * Acceptance tests for the catalogue, written BEFORE the code.
 *   US-05 categories   US-06 add product   US-07 edit product
 *   US-08 deactivate / delete product      US-09 product list
 */
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createProduct } from '../src/modules/products/product.service.js';
import { adminToken, employeeToken } from './helpers/auth.js';
import { prisma, resetDatabase } from './helpers/db.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof adminToken>>;

beforeEach(async () => {
  await resetDatabase();
  admin = await adminToken();
});
afterAll(() => prisma.$disconnect());

const api = {
  get: (path: string, h = admin.header) => request(app).get(`/api/v1${path}`).set(h),
  post: (path: string, body: object, h = admin.header) =>
    request(app).post(`/api/v1${path}`).set(h).send(body),
  patch: (path: string, body: object, h = admin.header) =>
    request(app).patch(`/api/v1${path}`).set(h).send(body),
  del: (path: string, h = admin.header) => request(app).delete(`/api/v1${path}`).set(h),
};

const category = (name = 'Smartphones', isActive = true) =>
  prisma.category.create({ data: { name, isActive } });

const product = async (
  name = 'Galaxy A15',
  over: {
    categoryId?: string;
    price?: string;
    lowStockLevel?: number;
    status?: 'ACTIVE' | 'INACTIVE';
  } = {},
) => {
  const categoryId = over.categoryId ?? (await category(`Cat for ${name}`)).id;
  return prisma.product.create({
    data: {
      name,
      categoryId,
      price: over.price ?? '1000.00',
      lowStockLevel: over.lowStockLevel ?? 0,
      status: over.status ?? 'ACTIVE',
    },
  });
};

const shopStock = (productId: string, quantity: number) =>
  prisma.inventoryBalance.create({ data: { productId, location: 'SHOP', quantity } });

const employeeStock = async (productId: string, quantity: number) => {
  const e = await prisma.employee.create({
    data: {
      code: 'EMP-0009',
      fullName: 'Asha Rao',
      phone: '9000000009',
      joinedOn: new Date('2026-01-01'),
    },
  });
  await prisma.inventoryBalance.create({
    data: { productId, location: 'EMPLOYEE', employeeId: e.id, quantity },
  });
  return e;
};

describe('access rules', () => {
  it('refuses everything without a token', async () => {
    expect((await request(app).get('/api/v1/categories')).status).toBe(401);
    expect((await request(app).get('/api/v1/products')).status).toBe(401);
  });

  it('lets an employee read but not change the catalogue', async () => {
    const emp = await employeeToken();
    const c = await category();
    const p = await product('Phone', { categoryId: c.id });

    expect((await api.get('/categories', emp.header)).status).toBe(200);
    expect((await api.get('/products', emp.header)).status).toBe(200);
    expect((await api.post('/categories', { name: 'X' }, emp.header)).status).toBe(403);
    expect((await api.patch(`/categories/${c.id}`, { name: 'Y' }, emp.header)).status).toBe(403);
    expect(
      (await api.post('/products', { name: 'P', categoryId: c.id, price: '1' }, emp.header)).status,
    ).toBe(403);
    expect((await api.patch(`/products/${p.id}`, { price: '2' }, emp.header)).status).toBe(403);
    expect((await api.del(`/products/${p.id}`, emp.header)).status).toBe(403);
    expect((await api.get(`/products/${p.id}`, emp.header)).status).toBe(403);
  });
});

describe('US-05 categories', () => {
  it('creates a category', async () => {
    const res = await api.post('/categories', { name: '  Televisions ' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Televisions', isActive: true });
    expect(res.body.id).toEqual(expect.any(String));
  });

  it('refuses a blank name', async () => {
    const res = await api.post('/categories', { name: '   ' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('refuses a duplicate name, ignoring capital letters (BR-16)', async () => {
    await category('TVs');

    const res = await api.post('/categories', { name: 'tvs' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE');
  });

  it('lists categories by name with their active product counts', async () => {
    const b = await category('Beta');
    await category('Alpha');
    await product('P1', { categoryId: b.id });
    await product('P2', { categoryId: b.id });
    await product('P3', { categoryId: b.id, status: 'INACTIVE' });

    const res = await api.get('/categories');

    expect(res.status).toBe(200);
    expect(res.body.items.map((c: { name: string }) => c.name)).toEqual(['Alpha', 'Beta']);
    expect(res.body.items[1].activeProductCount).toBe(2);
    expect(res.body.items[0].activeProductCount).toBe(0);
  });

  it('filters by status', async () => {
    await category('On');
    await category('Off', false);

    const active = await api.get('/categories?status=ACTIVE');
    const inactive = await api.get('/categories?status=INACTIVE');

    expect(active.body.items.map((c: { name: string }) => c.name)).toEqual(['On']);
    expect(inactive.body.items.map((c: { name: string }) => c.name)).toEqual(['Off']);
  });

  it('renames a category', async () => {
    const c = await category('Phones');

    const res = await api.patch(`/categories/${c.id}`, { name: 'Smartphones' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Smartphones');
  });

  it('allows changing only the capital letters of its own name', async () => {
    const c = await category('tvs');

    expect((await api.patch(`/categories/${c.id}`, { name: 'TVs' })).status).toBe(200);
  });

  it("refuses renaming to another category's name", async () => {
    await category('TVs');
    const c = await category('Phones');

    const res = await api.patch(`/categories/${c.id}`, { name: 'tvs' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE');
  });

  it('deactivates and reactivates a category with no active products', async () => {
    const c = await category();
    await product('Old', { categoryId: c.id, status: 'INACTIVE' });

    const off = await api.patch(`/categories/${c.id}`, { isActive: false });
    const on = await api.patch(`/categories/${c.id}`, { isActive: true });

    expect(off.body.isActive).toBe(false);
    expect(on.body.isActive).toBe(true);
  });

  it('refuses to deactivate a category that still has active products', async () => {
    const c = await category();
    await product('Phone', { categoryId: c.id });

    const res = await api.patch(`/categories/${c.id}`, { isActive: false });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CATEGORY_HAS_ACTIVE_PRODUCTS');
  });

  it('answers 404 for an unknown category', async () => {
    const res = await api.patch('/categories/019b0000-0000-7000-8000-000000000000', { name: 'X' });

    expect(res.status).toBe(404);
  });

  it('refuses an empty change', async () => {
    const c = await category();

    expect((await api.patch(`/categories/${c.id}`, {})).status).toBe(400);
  });
});

describe('US-06 add a product', () => {
  it('creates a product with defaults and no stock', async () => {
    const c = await category();

    const res = await api.post('/products', {
      name: 'Galaxy A15',
      categoryId: c.id,
      price: '14999.00',
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Galaxy A15',
      price: '14999.00',
      lowStockLevel: 0,
      status: 'ACTIVE',
      shopStock: 0,
      category: { id: c.id, name: 'Smartphones' },
    });
  });

  it('puts the opening stock in the shop and in the history (BR-02, BR-04)', async () => {
    const c = await category();

    const res = await api.post('/products', {
      name: 'Oppo A5',
      categoryId: c.id,
      price: '30000',
      lowStockLevel: 5,
      openingStock: 12,
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ shopStock: 12, employeeStock: 0, isLowStock: false });
    expect((await api.get(`/products/${res.body.id}`)).body.shopStock).toBe(12);
    const moves = await prisma.stockMovement.findMany({ where: { productId: res.body.id } });
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({
      movementType: 'OPENING_STOCK',
      quantity: 12,
      sourceLocation: 'EXTERNAL',
      destinationLocation: 'SHOP',
      createdById: admin.user.id,
    });
  });

  it('an opening stock of 0 writes no history, so it can still be entered later', async () => {
    const c = await category();

    const res = await api.post('/products', {
      name: 'P',
      categoryId: c.id,
      price: '1',
      openingStock: 0,
    });

    expect(res.status).toBe(201);
    expect(await prisma.stockMovement.count()).toBe(0);
  });

  it.each([[-1], [1.5], ['12'], [1_000_001]])(
    'refuses the opening stock %j and saves no product',
    async (openingStock) => {
      const c = await category();

      const res = await api.post('/products', {
        name: 'P',
        categoryId: c.id,
        price: '1',
        openingStock,
      });

      expect(res.status).toBe(400);
      expect(await prisma.product.count()).toBe(0);
    },
  );

  it('if the stock cannot be saved, the product is not saved either', async () => {
    const c = await category();
    const nobody = '019b0000-0000-7000-8000-000000000000'; // makes the movement fail

    await expect(
      createProduct(
        { name: 'P', categoryId: c.id, price: '1', lowStockLevel: 0, openingStock: 5 },
        nobody,
      ),
    ).rejects.toThrow();

    expect(await prisma.product.count()).toBe(0);
    expect(await prisma.inventoryBalance.count()).toBe(0);
  });

  it('saving the same new product twice at once adds its stock only once', async () => {
    const c = await category();
    const body = { name: 'P', categoryId: c.id, price: '1', openingStock: 7 };

    const both = await Promise.all([api.post('/products', body), api.post('/products', body)]);

    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const shop = await prisma.inventoryBalance.findMany();
    expect(shop.map((b) => b.quantity)).toEqual([7]);
  });

  it('writes money as a string with two decimals', async () => {
    const c = await category();

    const res = await api.post('/products', {
      name: 'Cable',
      categoryId: c.id,
      price: '99.5',
      lowStockLevel: 10,
    });

    expect(res.body.price).toBe('99.50');
    expect(res.body.lowStockLevel).toBe(10);
  });

  it('accepts a price given as a number and a price of zero', async () => {
    const c = await category();

    expect(
      (await api.post('/products', { name: 'A', categoryId: c.id, price: 250 })).body.price,
    ).toBe('250.00');
    expect((await api.post('/products', { name: 'B', categoryId: c.id, price: 0 })).status).toBe(
      201,
    );
  });

  it.each([['-1'], ['10.999'], ['abc'], [''], ['1e3']])('refuses the price %j', async (price) => {
    const c = await category();

    const res = await api.post('/products', { name: 'P', categoryId: c.id, price });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('refuses a negative or fractional low-stock level', async () => {
    const c = await category();

    expect(
      (await api.post('/products', { name: 'P', categoryId: c.id, price: '1', lowStockLevel: -1 }))
        .status,
    ).toBe(400);
    expect(
      (await api.post('/products', { name: 'Q', categoryId: c.id, price: '1', lowStockLevel: 1.5 }))
        .status,
    ).toBe(400);
  });

  it('requires name, category and price', async () => {
    const c = await category();

    expect((await api.post('/products', { categoryId: c.id, price: '1' })).status).toBe(400);
    expect((await api.post('/products', { name: 'P', price: '1' })).status).toBe(400);
    expect((await api.post('/products', { name: 'P', categoryId: c.id })).status).toBe(400);
  });

  it('refuses a duplicate name, ignoring capital letters', async () => {
    const c = await category();
    await product('Galaxy A15', { categoryId: c.id });

    const res = await api.post('/products', { name: 'GALAXY a15', categoryId: c.id, price: '1' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE');
  });

  it('refuses an unknown or inactive category', async () => {
    const off = await category('Retired', false);

    const unknown = await api.post('/products', {
      name: 'P',
      categoryId: '019b0000-0000-7000-8000-000000000000',
      price: '1',
    });
    const inactive = await api.post('/products', { name: 'Q', categoryId: off.id, price: '1' });

    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe('CATEGORY_NOT_FOUND');
    expect(inactive.status).toBe(422);
    expect(inactive.body.error.code).toBe('CATEGORY_INACTIVE');
  });
});

describe('US-07 edit a product', () => {
  it('changes name, category, price and low-stock level', async () => {
    const p = await product('Old name');
    const other = await category('Accessories');

    const res = await api.patch(`/products/${p.id}`, {
      name: 'New name',
      categoryId: other.id,
      price: '2500',
      lowStockLevel: 4,
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: 'New name',
      price: '2500.00',
      lowStockLevel: 4,
      category: { name: 'Accessories' },
    });
  });

  it('changes only what is sent', async () => {
    const p = await product('Keep me', { price: '777.00', lowStockLevel: 3 });

    const res = await api.patch(`/products/${p.id}`, { price: '800' });

    expect(res.body).toMatchObject({ name: 'Keep me', price: '800.00', lowStockLevel: 3 });
  });

  it('refuses a name another product already has', async () => {
    await product('Taken');
    const p = await product('Mine');

    const res = await api.patch(`/products/${p.id}`, { name: 'taken' });

    expect(res.status).toBe(409);
  });

  it('does not change the value of past returns when the price changes (BR-12)', async () => {
    const p = await product('Phone', { price: '1000.00' });
    const emp = await employeeStock(p.id, 0);
    const ret = await prisma.stockReturn.create({
      data: {
        number: 'RET-000001',
        employeeId: emp.id,
        returnDate: new Date('2026-12-01'),
        idempotencyKey: 'k1',
        createdById: admin.user.id,
      },
    });
    const item = await prisma.stockReturnItem.create({
      data: {
        returnId: ret.id,
        productId: p.id,
        heldQuantity: 5,
        unsoldQuantity: 2,
        soldQuantity: 3,
        unitPrice: '1000.00',
      },
    });

    await api.patch(`/products/${p.id}`, { price: '1200' });

    const after = await prisma.stockReturnItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(after.unitPrice.toString()).toBe('1000');
  });

  it('answers 404 for an unknown product', async () => {
    expect(
      (await api.patch('/products/019b0000-0000-7000-8000-000000000000', { price: '1' })).status,
    ).toBe(404);
  });

  it('refuses moving a product into an inactive category', async () => {
    const p = await product('Phone');
    const off = await category('Retired', false);

    const res = await api.patch(`/products/${p.id}`, { categoryId: off.id });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CATEGORY_INACTIVE');
  });
});

describe('US-08 deactivate or delete a product', () => {
  it('deactivates and reactivates a product with no stock', async () => {
    const p = await product();

    const off = await api.patch(`/products/${p.id}`, { status: 'INACTIVE' });
    const on = await api.patch(`/products/${p.id}`, { status: 'ACTIVE' });

    expect(off.body.status).toBe('INACTIVE');
    expect(on.body.status).toBe('ACTIVE');
  });

  it('refuses to deactivate while the shop holds stock (BR-06)', async () => {
    const p = await product();
    await shopStock(p.id, 5);

    const res = await api.patch(`/products/${p.id}`, { status: 'INACTIVE' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('PRODUCT_HAS_STOCK');
  });

  it('refuses to deactivate while an employee holds stock', async () => {
    const p = await product();
    await employeeStock(p.id, 2);

    const res = await api.patch(`/products/${p.id}`, { status: 'INACTIVE' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('PRODUCT_HAS_STOCK');
  });

  it('refuses to reactivate a product whose category is inactive', async () => {
    const off = await category('Retired', false);
    const p = await product('Old', { categoryId: off.id, status: 'INACTIVE' });

    const res = await api.patch(`/products/${p.id}`, { status: 'ACTIVE' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CATEGORY_INACTIVE');
  });

  it('deletes a product that never had stock movement', async () => {
    const p = await product();

    expect((await api.del(`/products/${p.id}`)).status).toBe(204);
    expect(await prisma.product.findUnique({ where: { id: p.id } })).toBeNull();
  });

  it('refuses to delete a product that has history', async () => {
    const p = await product();
    await prisma.stockMovement.create({
      data: {
        productId: p.id,
        quantity: 5,
        movementType: 'OPENING_STOCK',
        sourceLocation: 'EXTERNAL',
        destinationLocation: 'SHOP',
        createdById: admin.user.id,
      },
    });

    const res = await api.del(`/products/${p.id}`);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('IN_USE');
    expect(await prisma.product.findUnique({ where: { id: p.id } })).not.toBeNull();
  });

  it('answers 404 when deleting an unknown product', async () => {
    expect((await api.del('/products/019b0000-0000-7000-8000-000000000000')).status).toBe(404);
  });
});

describe('US-09 product list and detail', () => {
  it('shows stock, value of holdings and the low-stock flag', async () => {
    const p = await product('Phone', { lowStockLevel: 5 });
    await shopStock(p.id, 5);
    await employeeStock(p.id, 3);

    const res = await api.get('/products');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 25, total: 1 });
    expect(res.body.items[0]).toMatchObject({
      name: 'Phone',
      shopStock: 5,
      employeeStock: 3,
      isLowStock: true,
    });
  });

  it('flags low stock only at or below the level (BR-05)', async () => {
    const a = await product('At level', { lowStockLevel: 5 });
    const b = await product('Above level', { lowStockLevel: 5 });
    await shopStock(a.id, 5);
    await shopStock(b.id, 6);

    const res = await api.get('/products?sort=name');
    const byName = Object.fromEntries(
      res.body.items.map((i: { name: string; isLowStock: boolean }) => [i.name, i.isLowStock]),
    );

    expect(byName).toEqual({ 'At level': true, 'Above level': false });
  });

  it('treats a product with no stock row as zero stock', async () => {
    await product('Empty', { lowStockLevel: 0 });

    const res = await api.get('/products');

    expect(res.body.items[0]).toMatchObject({ shopStock: 0, employeeStock: 0, isLowStock: true });
  });

  it('filters: lowStock=true', async () => {
    const a = await product('Plenty', { lowStockLevel: 2 });
    const b = await product('Running out', { lowStockLevel: 2 });
    await shopStock(a.id, 50);
    await shopStock(b.id, 1);

    const res = await api.get('/products?lowStock=true');

    expect(res.body.items.map((i: { name: string }) => i.name)).toEqual(['Running out']);
    expect(res.body.total).toBe(1);
  });

  it('searches by name ignoring capital letters', async () => {
    await product('Galaxy A15');
    await product('Redmi Note');

    const res = await api.get('/products?q=GALAXY');

    expect(res.body.items.map((i: { name: string }) => i.name)).toEqual(['Galaxy A15']);
  });

  it('treats % and _ in a search as plain characters', async () => {
    await product('Cable 100%');
    await product('Cable 1000');

    const res = await api.get('/products?q=100%25');

    expect(res.body.items.map((i: { name: string }) => i.name)).toEqual(['Cable 100%']);
  });

  it('filters by category and by status', async () => {
    const c = await category('Phones');
    await product('In category', { categoryId: c.id });
    await product('Elsewhere');
    await product('Retired', { categoryId: c.id, status: 'INACTIVE' });

    const inCat = await api.get(`/products?categoryId=${c.id}&status=ACTIVE`);
    const inactive = await api.get('/products?status=INACTIVE');

    expect(inCat.body.items.map((i: { name: string }) => i.name)).toEqual(['In category']);
    expect(inactive.body.items.map((i: { name: string }) => i.name)).toEqual(['Retired']);
  });

  it('pages the results and reports the total', async () => {
    for (const n of ['A', 'B', 'C', 'D', 'E']) await product(n);

    const res = await api.get('/products?page=2&pageSize=2&sort=name&order=asc');

    expect(res.body.items.map((i: { name: string }) => i.name)).toEqual(['C', 'D']);
    expect(res.body).toMatchObject({ page: 2, pageSize: 2, total: 5 });
  });

  it('sorts by price, either direction', async () => {
    await product('Cheap', { price: '10.00' });
    await product('Dear', { price: '9000.00' });

    const desc = await api.get('/products?sort=price&order=desc');

    expect(desc.body.items.map((i: { name: string }) => i.name)).toEqual(['Dear', 'Cheap']);
  });

  it('refuses a page size over 100 and unknown sort fields', async () => {
    expect((await api.get('/products?pageSize=101')).status).toBe(400);
    expect((await api.get('/products?sort=passwordHash')).status).toBe(400);
    expect((await api.get('/products?page=0')).status).toBe(400);
  });

  it('shows one product with who holds it', async () => {
    const p = await product('Phone');
    await shopStock(p.id, 7);
    const emp = await employeeStock(p.id, 3);

    const res = await api.get(`/products/${p.id}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Phone', shopStock: 7, employeeStock: 3 });
    expect(res.body.heldBy).toEqual([
      { employeeId: emp.id, code: 'EMP-0009', fullName: 'Asha Rao', quantity: 3 },
    ]);
  });

  it('answers 404 for an unknown product', async () => {
    expect((await api.get('/products/019b0000-0000-7000-8000-000000000000')).status).toBe(404);
  });

  it('shows an employee only names and prices of active products (Q4, BR-15)', async () => {
    const emp = await employeeToken();
    const p = await product('Visible', { price: '500.00' });
    await product('Hidden', { status: 'INACTIVE' });
    await shopStock(p.id, 9);
    await employeeStock(p.id, 4);

    const res = await api.get('/products', emp.header);

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toEqual({
      id: p.id,
      name: 'Visible',
      price: '500.00',
      category: { id: p.categoryId, name: expect.any(String) },
    });
  });
});

describe('concurrency', () => {
  it('never leaves an active product inside an inactive category, even in a race', async () => {
    // Deactivating a category and adding a product to it at the same moment
    // must end in a consistent state, whichever request wins.
    for (let round = 0; round < 8; round++) {
      const c = await category(`Race ${round}`);

      await Promise.all([
        api.patch(`/categories/${c.id}`, { isActive: false }),
        api.post('/products', { name: `Racer ${round}`, categoryId: c.id, price: '1' }),
      ]);

      const after = await prisma.category.findUniqueOrThrow({ where: { id: c.id } });
      const active = await prisma.product.count({ where: { categoryId: c.id, status: 'ACTIVE' } });
      expect(after.isActive === false && active > 0, `round ${round}`).toBe(false);
    }
  });
});
