/**
 * A demonstration in one command:   npm run demo
 *
 * Starts the whole system (API and website) on its OWN database,
 * "electronics_demo", filled with sample data. The real data is never touched,
 * so anything may be tried in front of a customer.
 *
 *   npm run demo              start again from the sample data
 *   npm run demo -- --keep    continue with what is already there
 *
 * The demo logins are random, made once, and kept in apps/backend/.env.demo,
 * which Git ignores.
 */
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { letOneDayPass, preparePracticeDatabase } from './lib/practice-database.js';

const API_PORT = '4100';
const WEB_PORT = '5174';
const LOGINS = '.env.demo';

function loadLogins() {
  if (!existsSync(LOGINS)) {
    const password = () => randomBytes(6).toString('base64url');
    writeFileSync(
      LOGINS,
      [
        '# Logins for the demo only (npm run demo). Git ignores this file.',
        'DEMO_ADMIN_LOGIN=owner',
        `DEMO_ADMIN_PASSWORD=${password()}`,
        'DEMO_EMPLOYEE_LOGIN=ravi',
        `DEMO_EMPLOYEE_PASSWORD=${password()}`,
        '',
      ].join('\n'),
    );
  }
  loadEnvFile(LOGINS);
}

const products = [
  // name, category, price, low-stock level, delivered
  ['Galaxy A17 128GB', 'Smartphones', '18999.00', 10, 80],
  ['Redmi Note 15 256GB', 'Smartphones', '21999.00', 10, 60],
  ['iPhone 17 256GB', 'Smartphones', '82900.00', 3, 12],
  ['LG 1.5 Ton Split AC', 'Air Conditioners', '42990.00', 4, 15],
  ['Voltas 1 Ton Window AC', 'Air Conditioners', '27490.00', 4, 4],
  ['Samsung 43" Smart TV', 'Televisions', '31990.00', 5, 22],
  ['Sony Bravia 55" 4K TV', 'Televisions', '74990.00', 2, 8],
  ['Whirlpool 265 L Fridge', 'Refrigerators', '28490.00', 3, 10],
  ['USB-C Charger 25W', 'Accessories', '1299.00', 25, 200],
  ['Bluetooth Earbuds', 'Accessories', '2499.50', 20, 18],
] as const;

/** Sample data, made through the same services the API uses, so every rule holds. */
async function seed() {
  const { prisma } = await import('../src/config/prisma.js');
  const { hashPassword } = await import('../src/modules/auth/password.js');
  const { createProduct } = await import('../src/modules/products/product.service.js');
  const { receiveStock } = await import('../src/modules/inventory/intake.service.js');
  const { createEmployee } = await import('../src/modules/employees/employee.service.js');
  const { createAllocation } = await import('../src/modules/allocations/allocation.service.js');
  const { createSale } = await import('../src/modules/sales/sale.service.js');
  const { createReturn } = await import('../src/modules/returns/return.service.js');

  const admin = await prisma.user.create({
    data: {
      login: process.env.DEMO_ADMIN_LOGIN!,
      passwordHash: await hashPassword(process.env.DEMO_ADMIN_PASSWORD!),
      role: 'ADMIN',
    },
  });

  const categoryIds = new Map<string, string>();
  for (const name of new Set(products.map((p) => p[1]))) {
    categoryIds.set(name, (await prisma.category.create({ data: { name } })).id);
  }
  const ids: string[] = [];
  for (const [name, category, price, lowStockLevel] of products) {
    const categoryId = categoryIds.get(category)!;
    ids.push((await createProduct({ name, categoryId, price, lowStockLevel })).id);
  }
  await receiveStock(
    {
      lines: products.map((p, i) => ({ productId: ids[i]!, quantity: p[4] })),
      note: 'First delivery',
    },
    'demo-first-delivery',
    admin.id,
  );

  const people = [];
  for (const [fullName, phone] of [
    ['Ravi Kumar', '9000000001'],
    ['Anil Das', '9000000002'],
    ['Sita Reddy', '9000000003'],
  ] as const) {
    people.push(await createEmployee({ fullName, phone, joinedOn: new Date('2026-06-01') }));
  }
  const [ravi, anil] = people as [(typeof people)[0], (typeof people)[0]];
  const user = await prisma.user.create({
    data: {
      login: process.env.DEMO_EMPLOYEE_LOGIN!,
      passwordHash: await hashPassword(process.env.DEMO_EMPLOYEE_PASSWORD!),
      role: 'EMPLOYEE',
    },
  });
  await prisma.employee.update({ where: { id: ravi.id }, data: { userId: user.id } });

  // Yesterday: Ravi went out and came back; Anil has not returned his stock.
  const give = (employeeId: string, lines: [number, number][]) =>
    createAllocation(
      {
        employeeId,
        items: lines.map(([p, quantity]) => ({ productId: ids[p]!, quantity })),
        notes: null,
      },
      randomUUID(),
      admin.id,
    );
  await give(ravi.id, [
    [0, 12],
    [8, 30],
  ]);
  await give(anil.id, [
    [1, 6],
    [5, 2],
  ]);
  // What Ravi entered during the day. One charger is forgotten, so the owner sees a difference.
  const sold = (p: number, quantity: number, paymentMethod: 'CASH' | 'UPI' | 'CARD') =>
    createSale(
      ravi.id,
      { productId: ids[p]!, quantity, paymentMethod, priceSeen: products[p]![2] },
      randomUUID(),
    );
  await sold(0, 4, 'UPI');
  await sold(0, 1, 'CARD');
  await sold(0, 2, 'CASH');
  await sold(8, 10, 'CASH');
  await sold(8, 8, 'UPI');
  await createReturn(
    {
      employeeId: ravi.id,
      items: [
        { productId: ids[0]!, heldSeen: 12, unsold: 5 },
        { productId: ids[8]!, heldSeen: 30, unsold: 11 },
      ],
      notes: null,
    },
    randomUUID(),
    admin.id,
  );

  // Everything so far happened "just now"; make it yesterday.
  await letOneDayPass();
}

async function main() {
  loadLogins();
  // Before anything reads the settings; hence the imports inside functions.
  Object.assign(process.env, {
    PORT: API_PORT,
    WEB_PORT,
    API_URL: `http://localhost:${API_PORT}`,
    LOG_LEVEL: 'warn',
  });
  const keep = process.argv.includes('--keep');
  const { isNew } = await preparePracticeDatabase('electronics_demo', keep);
  if (isNew) await seed();

  await import('../src/server.js');
  const web = spawn('npm run dev --workspace @em/admin-web', {
    cwd: '../..',
    shell: true,
    stdio: 'inherit',
  });
  web.on('exit', (code) => process.exit(code ?? 0));

  console.log(`
  Demo ready:   http://localhost:${WEB_PORT}
  Logins:       see apps/backend/${LOGINS}
  Stop it with: Ctrl+C
`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
