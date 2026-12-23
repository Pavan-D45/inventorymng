/**
 * Is the system still fast after years of use? (npm run test:speed, NFR-12)
 *
 * Fills a database of its own with the largest shop of NFR-11 (2,000 products,
 * 10 employees, 500,000 stock movements), then asks the API for every screen
 * and saves one document of each kind. Fails if anything takes over 2 seconds.
 *
 * It measures the API on this computer; the internet connection comes on top.
 */
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { performance } from 'node:perf_hooks';
import { dropPracticeDatabase, preparePracticeDatabase } from './lib/practice-database.js';

const DB = 'electronics_speed';
const LIMIT_MS = 2000;
const PRODUCTS = 2000;
const EMPLOYEES = 10;
const LINES = 20; // products per employee per day
const DAYS = 834; // 834 days x 10 employees x 20 products x 3 movements = 500,400

async function fill() {
  const { prisma } = await import('../src/config/prisma.js');
  const admin = await prisma.user.create({
    data: { login: 'speed-admin', passwordHash: 'cannot-log-in', role: 'ADMIN' },
  });
  const users = [];
  for (let n = 1; n <= EMPLOYEES; n += 1) {
    const user = await prisma.user.create({
      data: { login: `speed-${n}`, passwordHash: 'cannot-log-in', role: 'EMPLOYEE' },
    });
    users.push(user);
    await prisma.employee.create({
      data: {
        code: `EMP-${String(n).padStart(4, '0')}`,
        fullName: `Employee ${n}`,
        phone: `90000000${String(n).padStart(2, '0')}`,
        joinedOn: new Date('2024-01-01'),
        userId: user.id,
      },
    });
  }

  // Every past day: each employee takes 5 of 20 products, brings back 2, sells 3.
  await prisma.$executeRaw`
    INSERT INTO categories (id, name, updated_at)
    SELECT gen_random_uuid(), 'Category ' || n, now() FROM generate_series(1, 20) n`;
  await prisma.$executeRaw`
    INSERT INTO products (id, name, category_id, price, low_stock_level, updated_at)
    SELECT gen_random_uuid(), 'Product ' || n,
           (SELECT id FROM categories WHERE name = 'Category ' || (n % 20 + 1)),
           100 + n, 5, now()
      FROM generate_series(1, ${PRODUCTS}::int) n`;
  await prisma.$executeRaw`
    CREATE UNLOGGED TABLE trips AS
    SELECT gen_random_uuid() AS allocation_id, gen_random_uuid() AS return_id,
           e.id AS employee_id, row_number() OVER (ORDER BY d DESC, e.code) AS n, d,
           ((now() AT TIME ZONE 'Asia/Kolkata')::date - d) AS day,
           now() - d * interval '1 day' AS at
      FROM employees e, generate_series(1, ${DAYS}::int) d`;
  await prisma.$executeRaw`
    CREATE UNLOGGED TABLE trip_lines AS
    SELECT t.*, p.id AS product_id, p.price
      FROM trips t
      CROSS JOIN generate_series(0, ${LINES - 1}::int) l
      JOIN (SELECT id, price, row_number() OVER (ORDER BY name) - 1 AS i FROM products) p
        ON p.i = (t.n * 37 + l * 101) % ${PRODUCTS}::int`;
  await prisma.$executeRaw`
    INSERT INTO stock_allocations (id, number, employee_id, allocation_date, idempotency_key, created_by_id, created_at)
    SELECT allocation_id, 'ALC-' || lpad(n::text, 6, '0'), employee_id, day,
           gen_random_uuid()::text, ${admin.id}::uuid, at - interval '8 hours' FROM trips`;
  await prisma.$executeRaw`
    INSERT INTO stock_returns (id, number, employee_id, return_date, idempotency_key, created_by_id, created_at)
    SELECT return_id, 'RET-' || lpad(n::text, 6, '0'), employee_id, day,
           gen_random_uuid()::text, ${admin.id}::uuid, at FROM trips`;
  // Deliveries that make up for everything sold, plus 1,000 in stock.
  await prisma.$executeRaw`
    INSERT INTO stock_movements (id, product_id, quantity, movement_type, source_location, destination_location, batch_id, created_by_id, created_at)
    SELECT gen_random_uuid(), p.id, 1000 + 3 * count(t.n)::int, 'STOCK_RECEIVED', 'EXTERNAL', 'SHOP',
           gen_random_uuid(), ${admin.id}::uuid, now() - interval '3 years'
      FROM products p LEFT JOIN trip_lines t ON t.product_id = p.id GROUP BY p.id`;
  await prisma.$executeRaw`
    INSERT INTO inventory_balances (id, product_id, location, quantity, updated_at)
    SELECT gen_random_uuid(), id, 'SHOP', 1000, now() FROM products`;
  await prisma.$executeRaw`
    INSERT INTO document_counters (series, last_value)
    VALUES ('ALC', ${DAYS * EMPLOYEES}::int), ('RET', ${DAYS * EMPLOYEES}::int)
    ON CONFLICT (series) DO UPDATE SET last_value = EXCLUDED.last_value`;
  // The big tables side by side, which is much faster than one after another.
  await Promise.all([
    prisma.$executeRaw`
      INSERT INTO stock_allocation_items (id, allocation_id, product_id, quantity)
      SELECT gen_random_uuid(), allocation_id, product_id, 5 FROM trip_lines`,
    prisma.$executeRaw`
      INSERT INTO stock_return_items (id, return_id, product_id, held_quantity, unsold_quantity, sold_quantity, unit_price)
      SELECT gen_random_uuid(), return_id, product_id, 5, 2, 3, price FROM trip_lines`,
    prisma.$executeRaw`
      INSERT INTO sales (id, employee_id, product_id, sale_date, quantity, unit_price, payment_method, idempotency_key, created_at, return_id)
      SELECT gen_random_uuid(), employee_id, product_id, day, 3, price,
             (enum_range(NULL::"PaymentMethod"))[1 + n % 4], gen_random_uuid()::text,
             at - interval '1 hour', return_id FROM trip_lines`,
    prisma.$executeRaw`
      INSERT INTO stock_movements (id, product_id, quantity, movement_type, source_location, destination_location, employee_id, allocation_id, return_id, created_by_id, created_at)
      SELECT gen_random_uuid(), product_id, m.quantity, m.type::"MovementType", m.source::"LocationType", m.target::"LocationType", employee_id,
             CASE WHEN m.type = 'EMPLOYEE_ALLOCATION' THEN allocation_id END,
             CASE WHEN m.type <> 'EMPLOYEE_ALLOCATION' THEN return_id END,
             ${admin.id}::uuid, at - m.before
        FROM trip_lines, (VALUES (5, 'EMPLOYEE_ALLOCATION', 'SHOP', 'EMPLOYEE', interval '8 hours')) AS m (quantity, type, source, target, before)`,
    prisma.$executeRaw`
      INSERT INTO stock_movements (id, product_id, quantity, movement_type, source_location, destination_location, employee_id, allocation_id, return_id, created_by_id, created_at)
      SELECT gen_random_uuid(), product_id, m.quantity, m.type::"MovementType", m.source::"LocationType", m.target::"LocationType", employee_id,
             CASE WHEN m.type = 'EMPLOYEE_ALLOCATION' THEN allocation_id END,
             CASE WHEN m.type <> 'EMPLOYEE_ALLOCATION' THEN return_id END,
             ${admin.id}::uuid, at - m.before
        FROM trip_lines, (VALUES (2, 'EMPLOYEE_RETURN', 'EMPLOYEE', 'SHOP', interval '0')) AS m (quantity, type, source, target, before)`,
    prisma.$executeRaw`
      INSERT INTO stock_movements (id, product_id, quantity, movement_type, source_location, destination_location, employee_id, allocation_id, return_id, created_by_id, created_at)
      SELECT gen_random_uuid(), product_id, m.quantity, m.type::"MovementType", m.source::"LocationType", m.target::"LocationType", employee_id,
             CASE WHEN m.type = 'EMPLOYEE_ALLOCATION' THEN allocation_id END,
             CASE WHEN m.type <> 'EMPLOYEE_ALLOCATION' THEN return_id END,
             ${admin.id}::uuid, at - m.before
        FROM trip_lines, (VALUES (3, 'EMPLOYEE_SALE', 'EMPLOYEE', 'EXTERNAL', interval '0')) AS m (quantity, type, source, target, before)`,
  ]);
  // Real databases do this by themselves in the background.
  await prisma.$executeRaw`VACUUM ANALYZE`;

  const { signToken } = await import('../src/modules/auth/token.js');
  return {
    admin: (await signToken(admin.id, 'ADMIN', admin.tokenVersion)).token,
    employee: (await signToken(users[0]!.id, 'EMPLOYEE', users[0]!.tokenVersion)).token,
  };
}

async function main() {
  Object.assign(process.env, { LOG_LEVEL: 'warn', NODE_ENV: 'test' });
  await preparePracticeDatabase(DB);
  console.log('Filling the database with years of data...');
  const tokens = await fill();

  const { prisma } = await import('../src/config/prisma.js');
  const { createApp } = await import('../src/app.js');
  const { auditLedger } = await import('../tests/helpers/ledger-audit.js');
  const movements = await prisma.stockMovement.count();
  if (movements < 500_000 || (await auditLedger()).length > 0) {
    throw new Error('The sample data is wrong, so measuring it would prove nothing.');
  }
  const server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://localhost:${(server.address() as AddressInfo).port}/api/v1`;

  const results: { name: string; ms: number }[] = [];
  async function call<T>(name: string, who: 'admin' | 'employee', path: string, body?: object) {
    const start = performance.now();
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${tokens[who]}`,
        ...(body && { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const answer = await res.text();
    const ms = performance.now() - start;
    // A refusal is quick, and would look like a good result.
    if (!res.ok) throw new Error(`${name}: ${res.status} ${answer.slice(0, 300)}`);
    results.push({ name, ms });
    return JSON.parse(answer) as T;
  }

  const product = await prisma.product.findFirstOrThrow({ where: { name: 'Product 1500' } });
  const employee = await prisma.employee.findFirstOrThrow({ where: { code: 'EMP-0001' } });
  const lines = (await prisma.product.findMany({ take: LINES })).map((p) => ({
    productId: p.id,
    quantity: 5,
  }));
  const reads: [string, 'admin' | 'employee', string][] = [
    ['Dashboard', 'admin', '/dashboard'],
    ['Products', 'admin', '/products'],
    ['Products, search', 'admin', '/products?q=1500'],
    ['Products, low stock only', 'admin', '/products?lowStock=true'],
    ['Employees', 'admin', '/employees'],
    ['Stock history', 'admin', '/inventory/movements'],
    ['Stock history, middle', 'admin', `/inventory/movements?page=${Math.ceil(movements / 50)}`],
    ['Stock history, last page', 'admin', `/inventory/movements?page=${Math.ceil(movements / 25)}`],
    [
      'Stock history, sales, last page',
      'admin',
      `/inventory/movements?type=EMPLOYEE_SALE&page=${Math.floor(movements / 75)}`,
    ],
    ['Stock history of a product', 'admin', `/inventory/movements?productId=${product.id}`],
    ['Allocations', 'admin', '/allocations'],
    ['Allocations of a product', 'admin', `/allocations?productId=${product.id}`],
    ['Returns', 'admin', '/returns'],
    ['Returns of an employee', 'admin', `/returns?employeeId=${employee.id}`],
    ['Sales, all years', 'admin', '/sales'],
    ['Amount received, all years', 'admin', '/sales/summary'],
    ['My stock', 'employee', '/me/stock'],
    ['My sales', 'employee', '/me/sales'],
    ['My amount received', 'employee', '/me/sales/summary'],
    ['My returns', 'employee', '/me/returns'],
  ];
  // Three rounds; the slowest counts, because users also meet the first, cold one.
  for (let round = 0; round < 3; round += 1) {
    for (const [name, who, path] of reads) await call(name, who, path);
  }

  const { productId } = lines[0]!;
  const { price } = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
  await call('Save: receive 20 products', 'admin', '/inventory/receipts', { lines });
  await call('Save: allocate 20 products', 'admin', '/allocations', {
    employeeId: employee.id,
    items: lines,
  });
  await call('Save: a sale', 'employee', '/me/sales', {
    productId,
    quantity: 1,
    paymentMethod: 'UPI',
    priceSeen: price.toFixed(2),
  });
  await call('Save: return 20 products', 'admin', '/returns', {
    employeeId: employee.id,
    items: lines.map((l) => ({ productId: l.productId, heldSeen: 5, unsold: 2 })),
  });

  const slowest = new Map<string, number>();
  for (const r of results) slowest.set(r.name, Math.max(slowest.get(r.name) ?? 0, r.ms));
  const table = [...slowest].sort((a, b) => b[1] - a[1]);
  console.log(`\n${movements.toLocaleString('en-IN')} stock movements. Slowest answer of each:\n`);
  for (const [name, ms] of table) console.log(`${ms.toFixed(0).padStart(6)} ms  ${name}`);

  server.close();
  await prisma.$disconnect();
  await dropPracticeDatabase(DB);
  const tooSlow = table.filter(([, ms]) => ms > LIMIT_MS);
  if (tooSlow.length > 0) throw new Error(`Slower than ${LIMIT_MS} ms: ${tooSlow.join('; ')}`);
  console.log(`\nAll within ${LIMIT_MS} ms (NFR-12).`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
