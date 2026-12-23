import { useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { useAuth, useUser } from '../auth/auth-context';

const groups = [
  {
    title: 'Every day',
    links: [
      ['/', 'Dashboard'],
      ['/allocations', 'Allocations'],
      ['/returns', 'Daily returns'],
      ['/sales', 'Sales'],
    ],
  },
  {
    title: 'Stock',
    links: [
      ['/products', 'Products'],
      ['/categories', 'Categories'],
      ['/stock', 'Receive stock'],
      ['/correct', 'Correct stock'],
      ['/history', 'Stock history'],
    ],
  },
  { title: 'People', links: [['/employees', 'Employees']] },
] as const;

export function AdminLayout() {
  const [open, setOpen] = useState(false);
  const { logout } = useAuth();
  const user = useUser();
  const close = () => setOpen(false);
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[14rem_1fr]">
      <div className="bg-brand text-white md:sticky md:top-0 md:flex md:h-dvh md:flex-col">
        <div className="flex items-center justify-between px-5 py-4">
          <span className="text-lg font-semibold tracking-tight">Shop Stock</span>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="menu"
            onClick={() => setOpen(!open)}
            className="min-h-10 rounded-md border border-white/40 px-3 text-sm font-semibold focus-visible:outline-white md:hidden"
          >
            {open ? 'Close menu' : 'Menu'}
          </button>
        </div>
        <div
          id="menu"
          className={`${open ? 'block' : 'hidden'} pb-4 md:flex md:flex-1 md:flex-col md:overflow-y-auto`}
        >
          <nav aria-label="Main" className="space-y-5 px-3 md:flex-1">
            {groups.map((g) => (
              <div key={g.title}>
                <p className="px-2 pb-1 text-sm text-white/70">{g.title}</p>
                {g.links.map(([to, label]) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === '/'}
                    onClick={close}
                    className={({ isActive }) =>
                      `block rounded-md px-2 py-2 text-sm font-medium focus-visible:outline-white ${isActive ? 'bg-white text-brand' : 'hover:bg-white/10'}`
                    }
                  >
                    {label}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <div className="mt-5 px-5 text-sm">
            <p className="text-white/70">Signed in as {user.login}</p>
            <div className="mt-2 flex gap-4 font-medium">
              <NavLink to="/password" onClick={close} className="py-1 hover:underline">
                Password
              </NavLink>
              <button type="button" onClick={logout} className="py-1 hover:underline">
                Log out
              </button>
            </div>
          </div>
        </div>
      </div>
      <main className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 md:px-8">
        <Outlet />
      </main>
    </div>
  );
}
