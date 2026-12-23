/**
 * One day in the shop, from an empty system to the next morning. Every step
 * continues where the one before stopped; if one fails, the rest is skipped.
 *
 * The API tests check each rule in detail. These check that the screens, the
 * API and the database work TOGETHER, with the numbers worked out by hand.
 */
import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  button,
  dialogButton,
  expectCell,
  expectFigure,
  expectMessage,
  expectNoSidewaysScroll,
  goTo,
  laptop,
  logIn,
  onServer,
  openBrowserFor,
  phone,
} from './helpers';

test.describe.configure({ mode: 'serial' });

const temporaryPassword = randomBytes(9).toString('base64url');
const ownPassword = randomBytes(9).toString('base64url');
const crashes: string[] = [];
let owner: Page;
let ravi: Page;

test.beforeAll(async ({ browser }) => {
  owner = await openBrowserFor(browser, laptop, crashes);
  ravi = await openBrowserFor(browser, phone, crashes);
});
test.afterEach(() => expect(crashes, 'errors inside the page').toEqual([]));

async function addProduct(name: string, price: string, quantity: string) {
  await button(owner, 'Add product').click();
  await owner.getByRole('dialog').getByLabel('Name').fill(name);
  await owner.getByRole('dialog').getByLabel('Category').selectOption('Electronics');
  await owner.getByLabel('Price (₹)').fill(price);
  await dialogButton(owner, 'Add product').click();
  await expectMessage(owner, /Product added/);

  await button(owner, 'Add stock').click();
  await owner.getByLabel('Product name').fill(name);
  await owner.getByRole('option', { name }).click();
  await owner.getByLabel('Quantity').fill(quantity);
  await dialogButton(owner, 'Add stock').click();
  await expectMessage(owner, `${quantity} added. ${name}: ${quantity} in the shop`);
}

async function addEmployee(name: string, phoneNumber: string) {
  await button(owner, 'Add employee').click();
  await owner.getByLabel('Full name').fill(name);
  await owner.getByRole('dialog').getByLabel('Phone').fill(phoneNumber);
  await dialogButton(owner, 'Add employee').click();
  await expectMessage(owner, 'Employee added');
}

/** Fills the allocation up to and including the last button. */
async function allocate(employee: RegExp, lines: [product: string, quantity: string][]) {
  await owner.goto('/allocations/new');
  const option = await owner.getByRole('option', { name: employee }).getAttribute('value');
  await owner.getByLabel('Employee').selectOption(option!);
  for (const [product, quantity] of lines) {
    await owner.getByLabel('Add a product').fill(product);
    await owner.getByRole('option', { name: product }).click();
    await owner.getByLabel(`Quantity of ${product}`).fill(quantity);
  }
  await button(owner, 'Review').click();
  await dialogButton(owner, 'Allocate stock').click();
}

async function fillSale(product: RegExp, quantity: string, method: string) {
  await button(ravi, 'Record sale').click();
  const dialog = ravi.getByRole('dialog');
  const option = await dialog.getByRole('option', { name: product }).getAttribute('value');
  await dialog.getByLabel('Product').selectOption(option!);
  await dialog.getByLabel('Quantity').fill(quantity);
  await dialog.getByLabel(method, { exact: true }).check();
}
async function sell(product: RegExp, quantity: string, method: string, amount: string) {
  await fillSale(product, quantity, method);
  await dialogButton(ravi, 'Save sale').click();
  await expectMessage(ravi, `Saved: ${amount}, ${method}`);
  await expect(ravi.getByRole('dialog')).toBeHidden();
}

test('US-01, 05, 06, 10, 12, 16: the owner sets up an empty shop', async () => {
  await logIn(owner, 'owner', process.env.E2E_ADMIN_PASSWORD!);
  await expect(owner.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  await goTo(owner, 'Categories');
  await button(owner, 'Add category').click();
  await owner.getByLabel('Name').fill('Electronics');
  await dialogButton(owner, 'Add category').click();
  await expectMessage(owner, 'Category added');

  await goTo(owner, 'Products');
  await addProduct('Phone X', '14999', '100');
  await addProduct('Fast Charger', '1299.50', '50');
  await expectCell(owner, 'Products', 'Phone X', 'Price', '₹14,999.00');

  await goTo(owner, 'Employees');
  await addEmployee('Ravi Kumar', '9000000001');
  await addEmployee('Anil Das', '9000000002');
  await button(owner, 'Create login for Ravi Kumar').click();
  await owner.getByRole('dialog').getByLabel('Login').fill('ravi');
  await owner.getByLabel('Temporary password').fill(temporaryPassword);
  await dialogButton(owner, 'Create login').click();
  await expectMessage(owner, 'Login created');
});

test('US-19: in the morning the owner gives out stock', async () => {
  await allocate(/Ravi Kumar/, [
    ['Phone X', '30'],
    ['Fast Charger', '10'],
  ]);
  await expectMessage(owner, 'ALC-000001: 40 units given to Ravi Kumar');
  await allocate(/Anil Das/, [['Phone X', '5']]);
  await expectMessage(owner, 'ALC-000002: 5 units given to Anil Das');

  await goTo(owner, 'Products');
  await expectCell(owner, 'Products', 'Phone X', 'In shop', '65');
  await expectCell(owner, 'Products', 'Phone X', 'With staff', '35');
  await expectCell(owner, 'Products', 'Fast Charger', 'In shop', '40');
});

test('US-02, 03, 25: Ravi logs in on his phone, chooses a password, sees his stock', async () => {
  await logIn(ravi, 'ravi', temporaryPassword);
  await expect(ravi.getByRole('heading', { name: 'Welcome, Ravi Kumar' })).toBeVisible();
  await ravi.getByLabel('Current password').fill(temporaryPassword);
  await ravi.getByLabel('New password', { exact: true }).fill(ownPassword);
  await ravi.getByLabel('Repeat the new password').fill(ownPassword);
  await button(ravi, 'Change password').click();

  await expectCell(ravi, 'Stock I hold', 'Phone X', 'Left', '30');
  await expectCell(ravi, 'Stock I hold', 'Fast Charger', 'Left', '10');
});

test('US-26: Ravi enters his sales with the way each was paid', async () => {
  await goTo(ravi, 'Sales');
  await sell(/Phone X/, '2', 'UPI', '₹29,998.00');
  await sell(/Phone X/, '20', 'Card', '₹2,99,980.00');
  await sell(/Fast Charger/, '4', 'Cash', '₹5,198.00');

  await expectFigure(ravi, 'Amount received', '₹3,35,176.00');
});

test('BR-17: he cannot sell more than he holds', async () => {
  await fillSale(/Phone X/, '9', 'Cash');
  await dialogButton(ravi, 'Save sale').click();
  await expect(ravi.getByText('You have only 8 left to sell')).toBeVisible();
  await dialogButton(ravi, 'Cancel').click();
});

test('BR-14: the connection drops after saving; saving again does not count twice', async () => {
  // The server receives and saves the sale, but its answer never arrives.
  await ravi.route(
    '**/api/v1/me/sales',
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await fillSale(/Fast Charger/, '3', 'Bank transfer');
  await dialogButton(ravi, 'Save sale').click();
  await expect(ravi.getByRole('alert')).toContainText('Save again without changing anything');

  await dialogButton(ravi, 'Save sale').click();
  await expectMessage(ravi, 'Saved: ₹3,898.50, Bank transfer');
  await expectFigure(ravi, 'Bank transfer', '₹3,898.50');
  await expectFigure(ravi, 'Amount received', '₹3,39,074.50');
});

test('US-27: he cancels a wrong sale and its money no longer counts', async () => {
  await sell(/Phone X/, '1', 'Cash', '₹14,999.00');
  await expectFigure(ravi, 'Amount received', '₹3,54,073.50');

  // The right one out of three: the row that says one unit.
  const row = ravi.getByRole('listitem').filter({ hasText: '1 × Phone X' });
  await row.getByRole('button', { name: 'Cancel sale of Phone X' }).click();
  await expect(ravi.getByRole('dialog')).toContainText('1 unit of Phone X, ₹14,999.00');
  await ravi.getByLabel('Reason').fill('Customer changed their mind');
  await dialogButton(ravi, 'Cancel sale').click();
  await expectMessage(ravi, 'Sale cancelled');

  await expect(ravi.getByText('Customer changed their mind')).toBeVisible();
  await expectFigure(ravi, 'Amount received', '₹3,39,074.50');
});

test('BR-15: he cannot reach anything of the owner', async () => {
  await ravi.goto('/employees');
  await expect(ravi.getByRole('heading', { name: 'Stock I hold' })).toBeVisible();

  // Not only the screens: his login is refused by the server itself.
  const answers = await ravi.evaluate(async () => {
    const headers = { Authorization: `Bearer ${localStorage.getItem('shop-stock.token')}` };
    const status = async (path: string) => (await fetch(`/api/v1${path}`, { headers })).status;
    return [
      await status('/me/stock'),
      await status('/dashboard'),
      await status('/sales'),
      await status('/employees'),
    ];
  });
  expect(answers).toEqual([200, 403, 403, 403]);
});

test('NFR-14: every employee screen fits a phone 360 pixels wide', async () => {
  for (const tab of ['My stock', 'Sales', 'Received', 'Returns', 'Me']) {
    await goTo(ravi, tab);
    await expect(ravi.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(ravi.getByText('Loading…')).toHaveCount(0);
    await expectNoSidewaysScroll(ravi);
  }
});

test('US-24, 28: the owner sees the money received today', async () => {
  await goTo(owner, 'Dashboard');
  await expectFigure(owner, 'Amount received today', '₹3,39,074.50');
  await expectFigure(owner, 'Cash', '₹5,198.00');
  await expectFigure(owner, 'UPI', '₹29,998.00');
  await expectFigure(owner, 'Card', '₹2,99,980.00');
  await expectFigure(owner, 'Bank transfer', '₹3,898.50');
  await expectFigure(owner, 'Units with staff', '45');
});

test('US-22, BR-20: in the evening the count shows a sale Ravi forgot; he adds it', async () => {
  await goTo(owner, 'Daily returns');
  await owner.getByRole('link', { name: 'Record return of Ravi Kumar' }).click();
  await owner.getByLabel('Unsold Phone X').fill('8');
  await owner.getByLabel('Unsold Fast Charger').fill('2');
  await expect(owner.getByText('Fast Charger: 1 sold but not entered')).toBeVisible();

  await goTo(ravi, 'Sales');
  await sell(/Fast Charger/, '1', 'Cash', '₹1,299.50');
  await button(owner, 'Check again').click();
  await expect(owner.getByText('sold but not entered')).toBeHidden();

  await button(owner, 'Review').click();
  await dialogButton(owner, 'Save return').click();
  await expectMessage(owner, 'RET-000001: 30 units sold');
  await expectCell(owner, 'Products in RET-000001', 'Phone X', 'Sold', '22');
  await expectCell(owner, 'Products in RET-000001', 'Phone X', 'Value sold', '₹3,29,978.00');
  await expectCell(owner, 'Products in RET-000001', 'Fast Charger', 'Received', '₹10,396.00');
});

test('BR-10, 11, 19: the day is closed: stock is back, Ravi holds nothing, sales are final', async () => {
  await goTo(owner, 'Products');
  await expectCell(owner, 'Products', 'Phone X', 'In shop', '73');
  await expectCell(owner, 'Products', 'Fast Charger', 'In shop', '42');
  await expectCell(owner, 'Products', 'Phone X', 'With staff', '5');

  await ravi.reload();
  await expectFigure(ravi, 'Amount received', '₹3,40,374.00');
  await expect(ravi.getByText('RET-000001').first()).toBeVisible();
  await expect(ravi.getByRole('button', { name: /^Cancel sale of/ })).toHaveCount(0);
  await goTo(ravi, 'My stock');
  await expect(ravi.getByText('You hold no stock right now.')).toBeVisible();
});

test('BR-09: next morning, Anil gets nothing new before his return is recorded', async () => {
  onServer('next-day');
  await owner.goto('/');
  await expectFigure(owner, 'Amount received today', '₹0.00');
  await expect(owner.getByText(/5 units since/)).toBeVisible();

  await allocate(/Anil Das/, [['Phone X', '10']]);
  await expect(owner.getByRole('alert').first()).toContainText('nothing was allocated');
  await owner.getByRole('link', { name: 'Record the return first' }).click();

  // He sold 2 and never entered them: a warning, but the return can be saved.
  await owner.getByLabel('Unsold Phone X').fill('3');
  await expect(owner.getByText('Phone X: 2 sold but not entered')).toBeVisible();
  await button(owner, 'Review').click();
  await dialogButton(owner, 'Save return').click();
  await expectMessage(owner, 'RET-000002: 2 units sold');

  await allocate(/Anil Das/, [['Phone X', '10']]);
  await expectMessage(owner, 'ALC-000003: 10 units given to Anil Das');
  await goTo(owner, 'Dashboard');
  await expect(owner.getByText('2 units sold but not entered (₹29,998.00)')).toBeVisible();
  await expectFigure(owner, 'Units in the shop', '108');
});

test('NFR-14: every owner screen fits a phone too', async () => {
  await owner.setViewportSize(phone);
  const paths = ['/', '/allocations', '/allocations/new', '/returns', '/sales', '/products'];
  paths.push('/categories', '/stock', '/correct', '/history', '/employees', '/password');
  for (const path of paths) {
    await owner.goto(path);
    await expect(owner.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(owner.getByText('Loading…')).toHaveCount(0);
    await expectNoSidewaysScroll(owner);
  }
  await owner.setViewportSize(laptop);
});

test('US-04: after logging out the browser shows nothing any more', async () => {
  await button(owner, 'Log out').click();
  await owner.goto('/sales');
  await expect(button(owner, 'Log in')).toBeVisible();
  await expect(owner.getByText('Amount received')).toHaveCount(0);
});

test('BR-02: at the end every stock number equals its history', () => {
  onServer('audit');
});
