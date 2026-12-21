/**
 * Proves the database itself enforces the stock rules, even if application
 * code has a bug. These rules come from the hand-written part of the
 * migration and from the schema's unique indexes.
 *
 * Each test writes deliberately bad data and expects PostgreSQL to refuse it.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createBasicFixtures, prisma, resetDatabase } from './helpers/db.js';

let f: Awaited<ReturnType<typeof createBasicFixtures>>;

beforeEach(async () => {
  await resetDatabase();
  f = await createBasicFixtures();
});

afterAll(() => prisma.$disconnect());

describe('inventory_balances', () => {
  it('refuses a negative quantity', async () => {
    await expect(
      prisma.inventoryBalance.create({
        data: { productId: f.product.id, location: 'SHOP', quantity: -1 },
      }),
    ).rejects.toThrow(/inventory_balances_quantity_check/);
  });

  it('refuses an update that would take stock below zero', async () => {
    const shop = await prisma.inventoryBalance.create({
      data: { productId: f.product.id, location: 'SHOP', quantity: 5 },
    });

    await expect(
      prisma.inventoryBalance.update({
        where: { id: shop.id },
        data: { quantity: { decrement: 6 } },
      }),
    ).rejects.toThrow(/inventory_balances_quantity_check/);

    const after = await prisma.inventoryBalance.findUniqueOrThrow({ where: { id: shop.id } });
    expect(after.quantity).toBe(5);
  });

  it('allows only one SHOP balance per product', async () => {
    await prisma.inventoryBalance.create({ data: { productId: f.product.id, location: 'SHOP' } });

    await expect(
      prisma.inventoryBalance.create({ data: { productId: f.product.id, location: 'SHOP' } }),
    ).rejects.toThrow();
  });

  it('allows only one balance per product per employee', async () => {
    const data = {
      productId: f.product.id,
      location: 'EMPLOYEE' as const,
      employeeId: f.employee.id,
    };
    await prisma.inventoryBalance.create({ data });

    await expect(prisma.inventoryBalance.create({ data })).rejects.toThrow();
  });

  it('requires an employee exactly when the location is EMPLOYEE', async () => {
    await expect(
      prisma.inventoryBalance.create({ data: { productId: f.product.id, location: 'EMPLOYEE' } }),
    ).rejects.toThrow(/inventory_balances_employee_check/);

    await expect(
      prisma.inventoryBalance.create({
        data: { productId: f.product.id, location: 'SHOP', employeeId: f.employee.id },
      }),
    ).rejects.toThrow(/inventory_balances_employee_check/);
  });

  it('refuses a balance for EXTERNAL', async () => {
    await expect(
      prisma.inventoryBalance.create({ data: { productId: f.product.id, location: 'EXTERNAL' } }),
    ).rejects.toThrow(/inventory_balances_location_check/);
  });
});

describe('stock_return_items (daily return lines)', () => {
  async function createReturn() {
    return prisma.stockReturn.create({
      data: {
        number: 'RET-000001',
        employeeId: f.employee.id,
        returnDate: new Date('2026-12-15'),
        idempotencyKey: 'test-key-1',
        createdById: f.user.id,
      },
    });
  }

  const line = (returnId: string) => ({
    returnId,
    productId: f.product.id,
    heldQuantity: 30,
    unsoldQuantity: 8,
    soldQuantity: 22,
    unitPrice: '14999.00',
  });

  it('accepts a line where unsold + sold = held', async () => {
    const r = await createReturn();
    const item = await prisma.stockReturnItem.create({ data: line(r.id) });
    expect(item.soldQuantity).toBe(22);
  });

  it('refuses a line where unsold + sold does not equal held', async () => {
    const r = await createReturn();

    await expect(
      prisma.stockReturnItem.create({ data: { ...line(r.id), soldQuantity: 21 } }),
    ).rejects.toThrow(/stock_return_items_balance_check/);
  });

  it('refuses a negative quantity even if the total adds up', async () => {
    const r = await createReturn();

    await expect(
      prisma.stockReturnItem.create({
        data: { ...line(r.id), unsoldQuantity: 31, soldQuantity: -1 },
      }),
    ).rejects.toThrow(/stock_return_items_quantities_check/);
  });
});

describe('stock_movements (the ledger)', () => {
  const movement = () => ({
    productId: f.product.id,
    quantity: 10,
    movementType: 'OPENING_STOCK' as const,
    sourceLocation: 'EXTERNAL' as const,
    destinationLocation: 'SHOP' as const,
    createdById: f.user.id,
  });

  it('accepts a valid movement', async () => {
    const m = await prisma.stockMovement.create({ data: movement() });
    expect(m.quantity).toBe(10);
  });

  it('cannot be edited', async () => {
    const m = await prisma.stockMovement.create({ data: movement() });

    await expect(
      prisma.stockMovement.update({ where: { id: m.id }, data: { quantity: 99 } }),
    ).rejects.toThrow(/append-only/);
  });

  it('cannot be deleted', async () => {
    const m = await prisma.stockMovement.create({ data: movement() });

    await expect(prisma.stockMovement.delete({ where: { id: m.id } })).rejects.toThrow(
      /append-only/,
    );
    expect(await prisma.stockMovement.count()).toBe(1);
  });

  it('refuses zero or negative quantities', async () => {
    await expect(
      prisma.stockMovement.create({ data: { ...movement(), quantity: 0 } }),
    ).rejects.toThrow(/stock_movements_quantity_check/);
  });

  it('refuses a move from a place to the same place', async () => {
    await expect(
      prisma.stockMovement.create({ data: { ...movement(), sourceLocation: 'SHOP' } }),
    ).rejects.toThrow(/stock_movements_direction_check/);
  });

  it('requires an employee when stock moves to or from an employee', async () => {
    await expect(
      prisma.stockMovement.create({
        data: {
          ...movement(),
          movementType: 'EMPLOYEE_ALLOCATION',
          sourceLocation: 'SHOP',
          destinationLocation: 'EMPLOYEE',
        },
      }),
    ).rejects.toThrow(/stock_movements_employee_check/);
  });
});

describe('catalogue', () => {
  it('treats product and category names as case-insensitive', async () => {
    await expect(prisma.category.create({ data: { name: 'SMARTPHONES' } })).rejects.toThrow();

    await expect(
      prisma.product.create({
        data: { name: 'galaxy a15 128gb', categoryId: f.category.id, price: '1.00' },
      }),
    ).rejects.toThrow();
  });

  it('stores prices exactly, without floating-point error', async () => {
    const p = await prisma.product.update({
      where: { id: f.product.id },
      data: { price: '12999.99' },
    });

    expect(p.price.toString()).toBe('12999.99');
    expect(p.price.plus('0.01').toString()).toBe('13000');
  });

  it('refuses a negative price or low-stock level', async () => {
    await expect(
      prisma.product.update({ where: { id: f.product.id }, data: { price: '-1' } }),
    ).rejects.toThrow(/products_price_check/);

    await expect(
      prisma.product.update({ where: { id: f.product.id }, data: { lowStockLevel: -1 } }),
    ).rejects.toThrow(/products_low_stock_level_check/);
  });

  it('refuses to delete a product that has stock history', async () => {
    await prisma.stockMovement.create({
      data: {
        productId: f.product.id,
        quantity: 1,
        movementType: 'OPENING_STOCK',
        sourceLocation: 'EXTERNAL',
        destinationLocation: 'SHOP',
        createdById: f.user.id,
      },
    });

    await expect(prisma.product.delete({ where: { id: f.product.id } })).rejects.toThrow();
  });
});
