/** The employee's phone view: four tabs at the bottom, nothing to edit. */
import { NavLink, Outlet } from 'react-router';
import { useAuth, useUser } from '../auth/auth-context';

const tabs = [
  ['/', 'My stock'],
  ['/allocations', 'Received'],
  ['/returns', 'Returns'],
  ['/profile', 'Me'],
] as const;

export function EmployeeLayout() {
  const user = useUser();
  const { logout } = useAuth();
  return (
    <div className="mx-auto min-h-dvh max-w-xl pb-20">
      <header className="flex items-center justify-between bg-brand px-4 py-4 text-white">
        <span className="font-semibold">{user.employee?.fullName ?? user.login}</span>
        <button
          type="button"
          onClick={logout}
          className="min-h-10 px-2 text-sm font-medium focus-visible:outline-white"
        >
          Log out
        </button>
      </header>
      <main className="px-4 py-5">
        <Outlet />
      </main>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 mx-auto grid max-w-xl grid-cols-4 border-t border-line bg-white"
      >
        {tabs.map(([to, label]) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex min-h-14 items-center justify-center border-t-2 text-sm font-medium ${isActive ? 'border-brand text-brand' : 'border-transparent text-muted'}`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
