import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Alert, Button, ErrorAlert, Panel, TextField } from '../components/ui';
import { useAuth } from './auth-context';

const schema = z.object({
  login: z.string().trim().min(1, 'Enter your login'),
  password: z.string().min(1, 'Enter your password'),
});

export function LoginPage() {
  const { state, login } = useAuth();
  const [failure, setFailure] = useState<unknown>(null);
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { login: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    setFailure(null);
    try {
      await login(v.login, v.password);
    } catch (error) {
      setFailure(error);
      form.resetField('password');
    }
  });

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Shop Stock</h1>
      <p className="mb-6 text-muted">Log in to continue.</p>
      <Panel className="p-6">
        <form onSubmit={submit} noValidate className="space-y-4">
          {state.status === 'signed-out' && state.notice && !failure && (
            <Alert tone="warn">{state.notice}</Alert>
          )}
          <ErrorAlert error={failure} />
          <TextField
            label="Login"
            autoComplete="username"
            autoCapitalize="none"
            autoFocus
            error={errors.login?.message}
            {...form.register('login')}
          />
          <TextField
            label="Password"
            type="password"
            autoComplete="current-password"
            error={errors.password?.message}
            {...form.register('password')}
          />
          <Button type="submit" busy={isSubmitting} className="w-full">
            Log in
          </Button>
        </form>
      </Panel>
    </main>
  );
}
