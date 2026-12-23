/** Change my password: from the menu, or forced after an admin set a temporary one. */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useToast } from '../components/toast';
import { Alert, Button, ErrorAlert, PageHeader, Panel, TextField } from '../components/ui';
import { ApiError } from '../lib/api';
import { useAuth, useUser } from './auth-context';

const schema = z
  .object({
    current: z.string().min(1, 'Enter your current password'),
    next: z.string().min(8, 'Use at least 8 characters').max(128, 'Use at most 128 characters'),
    again: z.string(),
  })
  .refine((v) => v.next === v.again, { path: ['again'], message: 'The passwords do not match' })
  .refine((v) => v.next !== v.current, {
    path: ['next'],
    message: 'Choose a password different from the current one',
  });

export function PasswordForm() {
  const { changePassword } = useAuth();
  const toast = useToast();
  const [failure, setFailure] = useState<unknown>(null);
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { current: '', next: '', again: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    setFailure(null);
    try {
      await changePassword(v.current, v.next);
      form.reset();
      toast('Password changed');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVALID_CREDENTIALS') {
        form.setError('current', { message: 'That is not your current password' });
      } else {
        setFailure(error);
      }
    }
  });

  return (
    <Panel className="max-w-md p-6">
      <form onSubmit={submit} noValidate className="space-y-4">
        <ErrorAlert error={failure} />
        <TextField
          label="Current password"
          type="password"
          autoComplete="current-password"
          error={errors.current?.message}
          {...form.register('current')}
        />
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters"
          error={errors.next?.message}
          {...form.register('next')}
        />
        <TextField
          label="Repeat the new password"
          type="password"
          autoComplete="new-password"
          error={errors.again?.message}
          {...form.register('again')}
        />
        <Button type="submit" busy={isSubmitting}>
          Change password
        </Button>
      </form>
    </Panel>
  );
}

export const PasswordPage = () => (
  <>
    <PageHeader title="Change password" />
    <PasswordForm />
    <LogoutEverywhere />
  </>
);

/** For a lost phone, or a shared computer someone forgot to log out of. */
export function LogoutEverywhere() {
  const { logoutEverywhere } = useAuth();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  return (
    <section className="mt-8 max-w-md space-y-3">
      <h2 className="font-semibold">Log out everywhere</h2>
      <p className="text-sm text-muted">
        Ends your session on every phone and computer, including this one. Your password stays the
        same.
      </p>
      <ErrorAlert error={failure} />
      <Button
        look="secondary"
        busy={busy}
        onClick={() => {
          setBusy(true);
          setFailure(null);
          logoutEverywhere().catch((error: unknown) => {
            setFailure(error);
            setBusy(false);
          });
        }}
      >
        Log out everywhere
      </Button>
    </section>
  );
}

/** Shown instead of everything else until the temporary password is replaced. */
export function ForcedPasswordPage() {
  const user = useUser();
  const { logout } = useAuth();
  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <PageHeader title={`Welcome, ${user.employee?.fullName ?? user.login}`} />
      <div className="space-y-4">
        <Alert tone="warn">
          You logged in with a temporary password. Choose your own to continue.
        </Alert>
        <PasswordForm />
        <Button look="quiet" onClick={logout}>
          Log out
        </Button>
      </div>
    </main>
  );
}
