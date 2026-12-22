/**
 * The inventory service (ADR-05): the ONLY code allowed to change stock.
 * Written before the code. Covers BR-01 (never negative), BR-02 (no stock
 * change without its movement), BR-03, and the rule that nothing else writes.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { moveStock } from '../src/modules/inventory/inventory.service.js';
import { adminToken } from './helpers/auth.js';
import { prisma, resetDatabase } from './helpers/db.js';
import { auditLedger } from './helpers/ledger-audit.js';

let admin: Awaited<ReturnType<typeof adminToken>>;
let productId: string;
let employeeId: string;

beforeEach(async () => {
  await resetDatabase();
  admin = await adminToken();
  const category = await prisma.category.create({ data: { name: 'Phones' } });
  productId = (
    await prisma.product.create({
      data: { name: 'Phone X', categoryId: category.id, price: '100' },
    })
  ).id;
  employeeId = (
    await prisma.employee.create({
      data: {
        code: 'EMP-0001',
        fullName: 'Ravi',
        phone: '9000000001',
        joinedOn: new Date('2026-01-01'),
      },
    })
  ).id;
});
afterAll(() => prisma.$disconnect());

type Move = Parameters<typeof moveStock>[1];
const move = (over: Partial<Move>) =>
  prisma.$transaction((tx) =>
    moveStock(tx, {
      productId,
      quantity: 10,
      type: 'STOCK_RECEIVED',
      from: { location: 'EXTERNAL' },
      to: { location: 'SHOP' },
      createdById: admin.user.id,
      ...over,
    }),
  );

const receive = (quantity: number) => move({ quantity });
const toEmployee = (quantity: number) =>
  move({
    quantity,
    type: 'EMPLOYEE_ALLOCATION',
    from: { location: 'SHOP' },
    to: { location: 'EMPLOYEE', employeeId },
  });
const fromEmployee = (quantity: number) =>
  move({
    quantity,
    type: 'EMPLOYEE_RETURN',
    from: { location: 'EMPLOYEE', employeeId },
    to: { location: 'SHOP' },
  });

const shop = async () =>
  (await prisma.inventoryBalance.findFirst({ where: { productId, location: 'SHOP' } }))?.quantity ??
  0;
const held = async () =>
  (await prisma.inventoryBalance.findFirst({ where: { productId, employeeId } }))?.quantity ?? 0;

describe('moveStock: places and balances', () => {
  it('creates the shop balance on first receipt and adds to it afterwards', async () => {
    const first = await receive(10);
    const second = await receive(5);

    expect(first.toBalanceAfter).toBe(10);
    expect(second.toBalanceAfter).toBe(15);
    expect(await shop()).toBe(15);
    expect(await prisma.stockMovement.count()).toBe(2);
  });

  it('moves stock from the shop to an employee and back', async () => {
    await receive(100);

    const out = await toEmployee(30);
    expect(out).toMatchObject({ fromBalanceAfter: 70, toBalanceAfter: 30 });

    const back = await fromEmployee(8);
    expect(back).toMatchObject({ fromBalanceAfter: 22, toBalanceAfter: 78 });
    expect([await shop(), await held()]).toEqual([78, 22]);
    expect(await auditLedger()).toEqual([]);
  });

  it('records the movement with the employee, type, places and creator', async () => {
    await receive(100);
    await toEmployee(30);

    const m = await prisma.stockMovement.findFirstOrThrow({ where: { employeeId } });

    expect(m).toMatchObject({
      productId,
      quantity: 30,
      movementType: 'EMPLOYEE_ALLOCATION',
      sourceLocation: 'SHOP',
      destinationLocation: 'EMPLOYEE',
      createdById: admin.user.id,
    });
  });

  it('records references and notes', async () => {
    const batchId = '019b0000-0000-7000-8000-0000000000aa';

    await move({ reference: { batchId }, notes: 'Bill 42' });

    const m = await prisma.stockMovement.findFirstOrThrow();
    expect(m).toMatchObject({ batchId, notes: 'Bill 42', allocationId: null, returnId: null });
  });

  it('a sale takes stock from the employee to "outside"', async () => {
    await receive(10);
    await toEmployee(10);

    await move({
      quantity: 4,
      type: 'EMPLOYEE_SALE',
      from: { location: 'EMPLOYEE', employeeId },
      to: { location: 'EXTERNAL' },
    });

    expect(await held()).toBe(6);
    expect(await auditLedger()).toEqual([]);
  });
});

describe('moveStock: refusing and rolling back', () => {
  it('refuses to take more than the source holds (BR-01), changing nothing', async () => {
    await receive(25);

    await expect(toEmployee(30)).rejects.toMatchObject({
      status: 422,
      code: 'INSUFFICIENT_STOCK',
      details: { productId, available: 25, requested: 30 },
    });

    expect(await shop()).toBe(25);
    expect(await held()).toBe(0);
    expect(await prisma.stockMovement.count()).toBe(1);
  });

  it('refuses when the source has no balance row at all', async () => {
    await expect(toEmployee(1)).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      details: { available: 0 },
    });
  });

  it('allows taking exactly everything', async () => {
    await receive(7);

    await toEmployee(7);

    expect(await shop()).toBe(0);
  });

  it('never changes a balance without its movement (BR-02)', async () => {
    await receive(50);

    // The movement cannot be saved (no such user), so the balance change must be undone too.
    await expect(
      toEmployee(10).then(() =>
        move({
          quantity: 5,
          type: 'EMPLOYEE_ALLOCATION',
          from: { location: 'SHOP' },
          to: { location: 'EMPLOYEE', employeeId },
          createdById: '019b0000-0000-7000-8000-000000000000',
        }),
      ),
    ).rejects.toThrow();

    expect([await shop(), await held()]).toEqual([40, 10]);
    expect(await auditLedger()).toEqual([]);
  });

  it('rolls back the first line when a later line fails (all or nothing)', async () => {
    await receive(10);

    await expect(
      prisma.$transaction(async (tx) => {
        const base = {
          type: 'EMPLOYEE_ALLOCATION' as const,
          from: { location: 'SHOP' as const },
          to: { location: 'EMPLOYEE' as const, employeeId },
          createdById: admin.user.id,
          productId,
        };
        await moveStock(tx, { ...base, quantity: 4 });
        await moveStock(tx, { ...base, quantity: 99 });
      }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });

    expect([await shop(), await held()]).toEqual([10, 0]);
  });
});

describe('moveStock: programming mistakes are rejected loudly', () => {
  it.each([[0], [-3], [1.5]])('quantity %s', async (quantity) => {
    await expect(receive(quantity)).rejects.toThrow(/whole number/i);
  });

  it('a movement from a place to itself', async () => {
    await expect(
      move({ type: 'STOCK_ADJUSTMENT', from: { location: 'SHOP' }, to: { location: 'SHOP' } }),
    ).rejects.toThrow(/not allowed/i);
  });

  it('a type used with the wrong places', async () => {
    await expect(
      move({
        type: 'OPENING_STOCK',
        from: { location: 'SHOP' },
        to: { location: 'EMPLOYEE', employeeId },
      }),
    ).rejects.toThrow(/not allowed/i);
    await expect(
      move({ type: 'EMPLOYEE_RETURN', from: { location: 'EXTERNAL' }, to: { location: 'SHOP' } }),
    ).rejects.toThrow(/not allowed/i);
  });
});

describe('concurrency', () => {
  it('two admins taking the last units together: exactly one wins', async () => {
    await receive(100);

    const results = await Promise.allSettled([toEmployee(60), toEmployee(60)]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect([await shop(), await held()]).toEqual([40, 60]);
    expect(await auditLedger()).toEqual([]);
  });

  it('many simultaneous receipts to a brand-new product all count', async () => {
    await Promise.all(Array.from({ length: 20 }, () => receive(1)));

    expect(await shop()).toBe(20);
    expect(await prisma.inventoryBalance.count({ where: { productId, location: 'SHOP' } })).toBe(1);
    expect(await auditLedger()).toEqual([]);
  });

  it('allocations and returns at the same moment never deadlock', async () => {
    await receive(1000);
    await toEmployee(500);

    const jobs = Array.from({ length: 12 }, (_, i) =>
      i % 2 === 0 ? toEmployee(5) : fromEmployee(5),
    );
    const results = await Promise.allSettled(jobs);

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(await auditLedger()).toEqual([]);
  });
});

describe('ADR-05: nothing else writes stock', () => {
  const root = join(import.meta.dirname, '..', 'src');
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
    });

  const forbidden = [
    /inventoryBalance\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/,
    /stockMovement\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/,
    /(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?(inventory_balances|stock_movements)\b/i,
  ];

  it('only inventory.service.ts changes balances or movements', () => {
    const offenders = walk(root)
      .filter((f) => !f.includes('generated'))
      .filter(
        (f) => relative(root, f).replaceAll('\\', '/') !== 'modules/inventory/inventory.service.ts',
      )
      .filter((f) => forbidden.some((re) => re.test(readFileSync(f, 'utf8'))))
      .map((f) => relative(root, f));

    expect(offenders).toEqual([]);
  });
});
