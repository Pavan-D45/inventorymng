/** Runs the real app against a pretend server. */
import type { AuthUser } from '@em/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { App } from '../src/app';
import { AuthProvider } from '../src/auth/auth-context';
import { ToastProvider } from '../src/components/toast';
import { tokenStore } from '../src/lib/api';

export interface Call {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
  key: string | null;
}
type Answer = { status?: number; json: unknown } | 'no answer';

export const refusal = (status: number, code: string, details?: unknown): Answer => ({
  status,
  json: { error: { code, message: `message for ${code}`, details } },
});

/** `answer` gets each request; the calls are kept so tests can look at them. */
export function pretendServer(answer: (call: Call) => Answer): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const call: Call = {
      method: init.method ?? 'GET',
      path: url.replace('/api/v1', ''),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      key: new Headers(init.headers).get('Idempotency-Key'),
    };
    calls.push(call);
    const a = answer(call);
    if (a === 'no answer') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200 });
  });
  return calls;
}

export const admin: AuthUser = {
  id: 'u1',
  login: 'owner',
  role: 'ADMIN',
  mustChangePassword: false,
  employee: null,
};
export const ravi: AuthUser = {
  id: 'u2',
  login: 'ravi',
  role: 'EMPLOYEE',
  mustChangePassword: false,
  employee: { id: 'e1', code: 'EMP-0001', fullName: 'Ravi Kumar' },
};
export const page = <T,>(items: T[]) => ({ items, page: 1, pageSize: 25, total: items.length });

export function openApp(address: string) {
  tokenStore.set('a-token');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[address]}>
        <AuthProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
