/** Who is signed in. The server decides what they may do; this only picks the screens. */
import { useQueryClient } from '@tanstack/react-query';
import type { AuthUser, ChangePasswordResponse, LoginResponse } from '@em/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, setSessionEndedHandler, tokenStore } from '../lib/api';

type State =
  | { status: 'loading' }
  | { status: 'offline'; error: unknown }
  | { status: 'signed-out'; notice?: string }
  | { status: 'signed-in'; user: AuthUser };

interface Auth {
  state: State;
  login: (login: string, password: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logout: () => void;
  /** Ends every session of this account, on all devices. */
  logoutEverywhere: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth must be used inside AuthProvider');
  return auth;
}

/** The signed-in user, for screens that are only shown when there is one. */
export function useUser(): AuthUser {
  const { state } = useAuth();
  if (state.status !== 'signed-in') throw new Error('Nobody is signed in');
  return state.user;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<State>(() =>
    tokenStore.get() ? { status: 'loading' } : { status: 'signed-out' },
  );

  const end = useCallback(
    (notice?: string) => {
      tokenStore.clear();
      // The next person on this computer must not see the previous one's data.
      queryClient.clear();
      setState({ status: 'signed-out', ...(notice && { notice }) });
    },
    [queryClient],
  );

  const restore = useCallback(
    () =>
      api<AuthUser>('/auth/me').then(
        (user) => setState({ status: 'signed-in', user }),
        (error: unknown) => {
          // An ended session was already handled by `end`; anything else is a connection problem.
          if (tokenStore.get()) setState({ status: 'offline', error });
        },
      ),
    [],
  );

  useEffect(() => {
    setSessionEndedHandler(() => end('Your session has ended. Please log in again.'));
    if (tokenStore.get()) void restore();
  }, [end, restore]);

  const value = useMemo<Auth>(
    () => ({
      state,
      login: async (login, password) => {
        const res = await api<LoginResponse>('/auth/login', {
          method: 'POST',
          body: { login, password },
        });
        queryClient.clear();
        tokenStore.set(res.token);
        setState({ status: 'signed-in', user: res.user });
      },
      changePassword: async (currentPassword, newPassword) => {
        const res = await api<ChangePasswordResponse>('/auth/change-password', {
          method: 'POST',
          body: { currentPassword, newPassword },
        });
        tokenStore.set(res.token);
        setState((s) =>
          s.status === 'signed-in' ? { ...s, user: { ...s.user, mustChangePassword: false } } : s,
        );
      },
      logout: () => end(),
      logoutEverywhere: async () => {
        await api('/auth/logout-all', { method: 'POST' });
        end('You are logged out on every device.');
      },
      retry: () => {
        setState({ status: 'loading' });
        void restore();
      },
    }),
    [state, end, restore, queryClient],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}
