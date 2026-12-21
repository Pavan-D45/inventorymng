/**
 * Proves the audit itself works: it must stay silent when the books are right
 * and speak up when a balance has been changed without its movement.
 * (A check that can never fail is worthless, so we test that it can.)
 *
 * Scenario, from the design's worked example (stage-02 section 2):
 *   100 Phone X received, 30 allocated to Ravi, 8 returned unsold, 22 sold.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createBasicFixtures, prisma, resetDatabase } from './helpers/db.js';
import { auditLedger } from './helpers/ledger-audit.js';

let f: Awaited<ReturnType<typeof createBasicFixtures>>;

beforeEach(async () => {
  await resetDatabase();
  f = await createBasicFixtures();
});

afterAll(() => prisma.$disconnect());

async function move(
  quantity: number,
  movementType: 'STOCK_RECEIVED' | 'EMPLOYEE_ALLOCATION' | 'EMPLOYEE_RETURN' | 'EMPLOYEE_SALE',
  sourceLocation: 'EXTERNAL' | 'SHOP' | 'EMPLOYEE',
  destinationLocation: 'EXTERNAL' | 'SHOP' | 'EMPLOYEE',
) {
  const involvesEmployee = sourceLocation === 'EMPLOYEE' || destinationLocation === 'EMPLOYEE';
  await prisma.stockMovement.create({
    data: {
      productId: f.product.id,
      quantity,
      movementType,
      sourceLocation,
      destinationLocation,
      employeeId: involvesEmployee ? f.employee.id : null,
      createdById: f.user.id,
    },
  });
}

/** The balances the example should end with: shop 78, Ravi 0. */
async function setBalances(shop: number, ravi: number) {
  await prisma.inventoryBalance.create({
    data: { productId: f.product.id, location: 'SHOP', quantity: shop },
  });
  await prisma.inventoryBalance.create({
    data: {
      productId: f.product.id,
      location: 'EMPLOYEE',
      employeeId: f.employee.id,
      quantity: ravi,
    },
  });
}

describe('ledger audit', () => {
  it('is silent when every balance equals its movements', async () => {
    await move(100, 'STOCK_RECEIVED', 'EXTERNAL', 'SHOP');
    await move(30, 'EMPLOYEE_ALLOCATION', 'SHOP', 'EMPLOYEE');
    await move(8, 'EMPLOYEE_RETURN', 'EMPLOYEE', 'SHOP');
    await move(22, 'EMPLOYEE_SALE', 'EMPLOYEE', 'EXTERNAL');
    await setBalances(78, 0);

    expect(await auditLedger()).toEqual([]);
  });

  it('reports a balance that changed without a movement', async () => {
    await move(100, 'STOCK_RECEIVED', 'EXTERNAL', 'SHOP');
    await move(30, 'EMPLOYEE_ALLOCATION', 'SHOP', 'EMPLOYEE');
    // The books say shop 70 and Ravi 30; someone secretly sets the shop to 75.
    await setBalances(75, 30);

    expect(await auditLedger()).toEqual([
      {
        productId: f.product.id,
        location: 'SHOP',
        employeeId: null,
        expected: 70,
        actual: 75,
      },
    ]);
  });

  it('reports a movement whose balance was never updated', async () => {
    await move(100, 'STOCK_RECEIVED', 'EXTERNAL', 'SHOP');
    // No balance rows were created at all.

    const mismatches = await auditLedger();

    expect(mismatches).toHaveLength(1);
    expect(mismatches[0]).toMatchObject({ location: 'SHOP', expected: 100, actual: 0 });
  });

  it('is silent on an empty database', async () => {
    expect(await auditLedger()).toEqual([]);
  });
});
