/** The behaviour that protects the shop's numbers, tested through the real screens. */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, openApp, page, pretendServer, ravi, refusal, type Call } from './helpers';

const phone = { productId: 'p1', name: 'Phone X', price: '14999.00', quantity: 30, value: '0' };
const cable = { productId: 'p2', name: 'Cable', price: '250.50', quantity: 5, value: '0' };
const employee = { id: 'e1', code: 'EMP-0001', fullName: 'Ravi Kumar', unitsHeld: 35 };
const savedReturn = {
  id: 'r1',
  number: 'RET-000001',
  returnDate: '2026-12-23',
  createdAt: '2026-12-23T12:00:00.000Z',
  employee,
  items: [],
  notes: null,
  createdBy: { id: 'u1', login: 'owner' },
  productCount: 2,
  totalHeldUnits: 35,
  totalUnsoldUnits: 8,
  totalSoldUnits: 27,
  totalSoldValue: '331230.50',
};
const click = async (name: string) =>
  userEvent.click((await screen.findAllByRole('button', { name })).at(-1)!);
const posts = (calls: Call[]) => calls.filter((c) => c.method === 'POST');

describe('record a return', () => {
  /** A server where the save is answered by `save`, given how many saves came before. */
  function returnServer(
    save: (nth: number) => ReturnType<typeof refusal>,
    held = [[phone, cable]],
  ) {
    let saves = 0;
    let reads = 0;
    return pretendServer((c) => {
      if (c.path === '/auth/me') return { json: admin };
      if (c.path === '/employees/e1') return { json: employee };
      if (c.path === '/employees/e1/stock') {
        return { json: { items: held[Math.min(reads++, held.length - 1)] } };
      }
      if (c.method === 'POST') return save(saves++);
      if (c.path === '/returns/r1') return { json: savedReturn };
      return { json: page([]) };
    });
  }

  it('works out sold and value while typing, and insists that every product is counted', async () => {
    const calls = returnServer(() => ({ status: 201, json: savedReturn }));
    openApp('/returns/new/e1');
    await userEvent.type(await screen.findByLabelText('Unsold Phone X'), '8');
    expect(screen.getByRole('row', { name: /Phone X/ }).textContent).toContain('₹3,29,978.00');

    await click('Review');
    expect(screen.getByText(/Count this product/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    await userEvent.type(screen.getByLabelText('Unsold Cable'), '6');
    expect(screen.getByText('Cannot be more than 5')).toBeTruthy();
    await userEvent.clear(screen.getByLabelText('Unsold Cable'));
    await userEvent.type(screen.getByLabelText('Unsold Cable'), '0');
    await click('Review');
    expect(within(screen.getByRole('dialog')).getByText('₹3,31,230.50')).toBeTruthy();

    await click('Save return');
    await screen.findByRole('heading', { name: 'RET-000001' });
    expect(posts(calls)).toHaveLength(1);
    expect(posts(calls)[0]?.body).toEqual({
      employeeId: 'e1',
      notes: '',
      items: [
        { productId: 'p1', heldSeen: 30, unsold: 8 },
        { productId: 'p2', heldSeen: 5, unsold: 0 },
      ],
    });
  });

  it('after a lost connection, saving again sends the same key', async () => {
    const calls = returnServer((nth) =>
      nth === 0 ? 'no answer' : { status: 200, json: savedReturn },
    );
    openApp('/returns/new/e1');
    await userEvent.type(await screen.findByLabelText('Unsold Phone X'), '8');
    await userEvent.type(screen.getByLabelText('Unsold Cable'), '0');
    await click('Review');
    await click('Save return');
    await screen.findByText(/never be saved twice/);
    // Even after closing the dialog and opening it again.
    await click('Go back');
    await click('Review');
    await click('Save return');
    await screen.findByRole('heading', { name: 'RET-000001' });
    const keys = posts(calls).map((c) => c.key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it('the held numbers never change by themselves while counting', async () => {
    const calls = returnServer(
      () => refusal(500, 'X'),
      [
        [phone, cable],
        [{ ...phone, quantity: 40 }, cable],
      ],
    );
    openApp('/returns/new/e1');
    await userEvent.type(await screen.findByLabelText('Unsold Phone X'), '8');
    // Coming back to the browser tab normally refreshes what is on screen.
    window.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/employees/e1').length).toBeGreaterThan(1),
    );
    expect(calls.filter((c) => c.path === '/employees/e1/stock')).toHaveLength(1);
  });

  it('when the held stock changed, shows the new numbers and asks to recount only those', async () => {
    returnServer(
      () => refusal(409, 'HELD_STOCK_CHANGED', []),
      [
        [phone, cable],
        [{ ...phone, quantity: 40 }, cable],
      ],
    );
    openApp('/returns/new/e1');
    await userEvent.type(await screen.findByLabelText('Unsold Phone X'), '8');
    await userEvent.type(screen.getByLabelText('Unsold Cable'), '2');
    await click('Review');
    await click('Save return');
    await screen.findByText(/changed while you were counting/);
    const box = (name: string) => screen.getByLabelText<HTMLInputElement>(`Unsold ${name}`);
    await waitFor(() => expect(box('Phone X').value).toBe(''));
    expect(screen.getByRole('row', { name: /Phone X/ }).textContent).toContain('40');
    expect(box('Cable').value).toBe('2');
  });
});

describe('allocate stock', () => {
  const product = { id: 'p1', name: 'Phone X', shopStock: 10 };
  const start = async (save: () => ReturnType<typeof refusal>) => {
    const calls = pretendServer((c) => {
      if (c.path === '/auth/me') return { json: admin };
      if (c.path.startsWith('/employees')) return { json: page([{ ...employee, unitsHeld: 0 }]) };
      if (c.path.startsWith('/products')) return { json: page([product]) };
      if (c.method === 'POST') return save();
      return { json: page([]) };
    });
    openApp('/allocations/new');
    await userEvent.selectOptions(await screen.findByLabelText('Employee'), 'e1');
    await userEvent.click(screen.getByLabelText('Add a product'));
    await screen.findByRole('option', { name: /Phone X/ });
    await userEvent.keyboard('{Enter}');
    return calls;
  };

  it('does not go on with more than the shop has', async () => {
    const calls = await start(() => refusal(500, 'X'));
    await userEvent.type(screen.getByLabelText('Quantity of Phone X'), '11');
    await click('Review');
    expect(screen.getByText('Only 10 in the shop')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts(calls)).toHaveLength(0);
  });

  it('shows the real number when someone else took the stock first', async () => {
    await start(() =>
      refusal(422, 'INSUFFICIENT_STOCK', [{ productId: 'p1', requested: 8, available: 3 }]),
    );
    await userEvent.type(screen.getByLabelText('Quantity of Phone X'), '8');
    await click('Review');
    await click('Allocate stock');
    expect(await screen.findByText('Only 3 in the shop')).toBeTruthy();
  });

  it("links to the return when yesterday's stock is still out", async () => {
    await start(() => refusal(422, 'PREVIOUS_DAY_STOCK_UNRETURNED'));
    await userEvent.type(screen.getByLabelText('Quantity of Phone X'), '1');
    await click('Review');
    await click('Allocate stock');
    const link = await screen.findByRole('link', { name: 'Record the return first' });
    expect(link.getAttribute('href')).toBe('/returns/new/e1');
  });
});

describe('correct stock to a count', () => {
  const products = [
    { id: 'p1', name: 'Phone X', shopStock: 10 },
    { id: 'p2', name: 'Cable', shopStock: 4 },
  ];
  const start = async (save: () => ReturnType<typeof refusal>) => {
    const calls = pretendServer((c) => {
      if (c.path === '/auth/me') return { json: admin };
      if (c.path.startsWith('/products')) return { json: page(products) };
      if (c.method === 'POST') return save();
      return { json: page([]) };
    });
    openApp('/correct');
    for (const p of products) {
      await userEvent.click(await screen.findByLabelText('Add a product you counted'));
      await screen.findByRole('option', { name: new RegExp(p.name) });
      await userEvent.keyboard('{Enter}');
    }
    return calls;
  };
  const type = (label: string, text: string) => userEvent.type(screen.getByLabelText(label), text);

  it('turns counts into differences, sends only what differs, and needs a reason', async () => {
    const calls = await start(() => ({ status: 201, json: { lines: [] } }));
    await type('Counted Phone X', '7');
    expect(screen.getByRole('row', { name: /Phone X/ }).textContent).toContain('-3');
    await type('Counted Cable', '4');
    await click('Review');
    expect(screen.getByText('Enter a reason')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await type('Reason', 'Monthly count');
    await click('Review');
    await click('Correct stock');
    await screen.findByText('Stock corrected: 1 product');
    expect(posts(calls).map((c) => c.body)).toEqual([
      {
        reason: 'Monthly count',
        lines: [{ productId: 'p1', direction: 'DECREASE', quantity: 3, shopStockSeen: 10 }],
      },
    ]);
    expect(posts(calls)[0]?.key).toBeTruthy();
  });

  it('says so when every count matches', async () => {
    const calls = await start(() => refusal(500, 'X'));
    await type('Counted Phone X', '10');
    await type('Counted Cable', '4');
    await type('Reason', 'Monthly count');
    await click('Review');
    expect(screen.getByText(/nothing to correct/)).toBeTruthy();
    expect(posts(calls)).toHaveLength(0);
  });

  it('when the shop number moved, shows the new one and asks to recount only that', async () => {
    await start(() =>
      refusal(409, 'SHOP_STOCK_CHANGED', [{ productId: 'p1', name: 'Phone X', shopStock: 6 }]),
    );
    await type('Counted Phone X', '7');
    await type('Counted Cable', '5');
    await type('Reason', 'Monthly count');
    await click('Review');
    await click('Correct stock');
    await screen.findByText(/Stock moved while you were counting/);
    const box = (name: string) => screen.getByLabelText<HTMLInputElement>(`Counted ${name}`);
    expect(box('Phone X').value).toBe('');
    expect(screen.getByRole('row', { name: /Phone X/ }).textContent).toContain('6');
    expect(box('Cable').value).toBe('5');
  });
});

describe('dashboard', () => {
  it('is the first page, and puts late returns one click away', async () => {
    pretendServer((c) => {
      if (c.path === '/auth/me') return { json: admin };
      return {
        json: {
          date: '2026-12-23',
          activeProducts: 142,
          shopUnits: 1380,
          activeEmployees: 4,
          employeeUnits: 96,
          notReturned: [{ employee, unitsHeld: 35, since: '2026-12-21' }],
          lowStock: {
            total: 12,
            items: [{ id: 'p2', name: 'Cable', shopStock: 2, lowStockLevel: 10 }],
          },
          recentMovements: [],
        },
      };
    });
    openApp('/');
    await screen.findByRole('heading', { name: 'Dashboard' });
    expect(screen.getByText('1,380')).toBeTruthy();
    expect(screen.getByText('35 units since 21-12-2026')).toBeTruthy();
    const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
    expect(href('Record return of Ravi Kumar')).toBe('/returns/new/e1');
    expect(href('See all (12)')).toBe('/products?low=1');
  });

  it('its low-stock link opens the products list already filtered', async () => {
    const calls = pretendServer((c) =>
      c.path === '/auth/me' ? { json: admin } : { json: page([]) },
    );
    openApp('/products?low=1');
    await screen.findByText('No products match these filters.');
    expect(
      calls.some((c) => c.path.startsWith('/products') && c.path.includes('lowStock=true')),
    ).toBe(true);
  });
});

describe('delete a product', () => {
  it('asks first, then shows why the server refuses', async () => {
    const product = { id: 'p1', name: 'Phone X', price: '1.00', status: 'ACTIVE', shopStock: 0 };
    const calls = pretendServer((c) => {
      if (c.path === '/auth/me') return { json: admin };
      if (c.method === 'DELETE') return refusal(409, 'IN_USE');
      if (c.path === '/categories') return { json: { items: [] } };
      return { json: page([{ ...product, employeeStock: 0, category: { id: 'c', name: 'C' } }]) };
    });
    const deletes = () => calls.filter((c) => c.method === 'DELETE').map((c) => c.path);
    openApp('/products');
    await click('Edit Phone X');
    await click('Delete…');
    await screen.findByRole('heading', { name: 'Delete Phone X?' });
    expect(deletes()).toEqual([]);
    await click('Delete product');
    expect(await screen.findByText('message for IN_USE')).toBeTruthy();
    expect(deletes()).toEqual(['/products/p1']);
  });
});

describe('lists', () => {
  it('filters the stock history by product and by employee', async () => {
    const calls = pretendServer((c) => {
      if (c.path === '/auth/me') return { json: admin };
      if (c.path.startsWith('/employees')) return { json: page([employee]) };
      if (c.path.startsWith('/products')) {
        return { json: page([{ id: 'p1', name: 'Phone X', shopStock: 1 }]) };
      }
      return { json: page([]) };
    });
    openApp('/history');
    await screen.findByRole('option', { name: /Ravi Kumar/ });
    await userEvent.selectOptions(screen.getByLabelText('Employee'), 'e1');
    await userEvent.click(screen.getByLabelText('Only one product'));
    await screen.findByRole('option', { name: /Phone X/ });
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(calls.at(-1)?.path).toBe('/inventory/movements?employeeId=e1&productId=p1&page=1'),
    );
  });

  it('filters allocations by employee and status, starting again at page 1', async () => {
    const calls = pretendServer((c) => {
      if (c.path === '/auth/me') return { json: admin };
      if (c.path.startsWith('/employees')) return { json: page([employee]) };
      return { json: page([]) };
    });
    openApp('/allocations');
    await screen.findByRole('option', { name: /Ravi Kumar/ });
    await userEvent.selectOptions(screen.getByLabelText('Employee'), 'e1');
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'CANCELLED');
    await screen.findByText('No allocations match these filters.');
    await waitFor(() =>
      expect(calls.at(-1)?.path).toBe('/allocations?employeeId=e1&status=CANCELLED&page=1'),
    );
  });
});

describe('log out everywhere', () => {
  it('asks the server, then forgets the login here too', async () => {
    const calls = pretendServer((c) => ({ json: c.path === '/auth/me' ? admin : null }));
    openApp('/password');
    await screen.findByRole('heading', { name: 'Log out everywhere' });
    await click('Log out everywhere');
    await screen.findByText('You are logged out on every device.');
    expect(posts(calls).map((c) => c.path)).toEqual(['/auth/logout-all']);
    expect(localStorage.length).toBe(0);
  });
});

describe('add stock from the products page', () => {
  /** A server that remembers the shop's number, like the real one. */
  const open = async (dropFirstAnswer = false) => {
    let shopStock = 10;
    let drop = dropFirstAnswer;
    const calls = pretendServer((c) => {
      if (c.path === '/auth/me') return { json: admin };
      if (c.path === '/categories') return { json: { items: [] } };
      if (c.path === '/inventory/receipts') {
        if (drop) {
          drop = false;
          return 'no answer';
        }
        const [line] = c.body?.lines as { quantity: number }[];
        shopStock += line!.quantity;
        return { status: 201, json: { lines: [{ shopStockAfter: shopStock }] } };
      }
      const product = { id: 'p1', name: 'Phone X', price: '1.00', status: 'ACTIVE', shopStock };
      return { json: page([{ ...product, employeeStock: 0, category: { id: 'c', name: 'C' } }]) };
    });
    openApp('/products');
    await screen.findByRole('row', { name: /Phone X/ });
    await click('Add stock');
    return calls;
  };

  it('asks for a product and a quantity, then the list shows the new number', async () => {
    const calls = await open();
    await userEvent.type(screen.getByLabelText('Product name'), 'phone');
    await screen.findByRole('option', { name: /Phone X/ });
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByLabelText('Quantity'));
    await userEvent.keyboard('5{Enter}');

    expect(await screen.findByText('5 added. Phone X: 15 in the shop')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole('row', { name: /Phone X/ }).textContent).toContain('15'),
    );
    expect(posts(calls).map((c) => c.body)).toEqual([
      { lines: [{ productId: 'p1', quantity: 5 }] },
    ]);
  });

  it('after a lost connection, saving again sends the same key', async () => {
    const calls = await open(true);
    await userEvent.type(screen.getByLabelText('Product name'), 'phone');
    await screen.findByRole('option', { name: /Phone X/ });
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('5{Enter}');
    await screen.findByText(/never be saved twice/);
    await click('Add stock');
    await screen.findByText('5 added. Phone X: 15 in the shop');
    const keys = posts(calls).map((c) => c.key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it('saves nothing without a product or with a bad quantity', async () => {
    const calls = await open();
    await userEvent.type(screen.getByLabelText('Quantity'), '0');
    await click('Add stock');
    expect(screen.getByText('Choose a product from the list')).toBeTruthy();
    expect(screen.getByText('Enter a whole number, 1 or more')).toBeTruthy();
    expect(posts(calls)).toHaveLength(0);
  });
});

describe('who sees what', () => {
  it('an employee gets only their own pages, whatever address they type', async () => {
    const calls = pretendServer((c) =>
      c.path === '/auth/me' ? { json: ravi } : { json: { items: [phone] } },
    );
    openApp('/employees');
    await screen.findByRole('heading', { name: 'Stock I hold' });
    expect(await screen.findByText('Phone X')).toBeTruthy();
    expect(screen.queryByText('Employees')).toBeNull();
    expect(calls.map((c) => c.path)).toEqual(['/auth/me', '/me/stock']);
  });

  it('a temporary password must be changed before anything else is shown', async () => {
    const calls = pretendServer(() => ({ json: { ...ravi, mustChangePassword: true } }));
    openApp('/');
    await screen.findByText(/temporary password/);
    expect(calls).toHaveLength(1);
  });

  it('an ended session goes back to the login page with an explanation', async () => {
    pretendServer((c) => (c.path === '/auth/me' ? { json: admin } : refusal(401, 'UNAUTHORIZED')));
    openApp('/products');
    await screen.findByText('Your session has ended. Please log in again.');
    expect(localStorage.length).toBe(0);
  });
});
