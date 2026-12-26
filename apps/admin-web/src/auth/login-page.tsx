import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Alert, Button, ErrorAlert, PasswordField, TextField } from '../components/ui';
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
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <header className="relative overflow-hidden bg-brand px-6 py-8 text-white lg:flex lg:w-[44%] lg:flex-col lg:justify-between lg:p-12">
        <Box className="absolute -right-10 -bottom-16 size-48 opacity-10 lg:-right-32 lg:-bottom-32 lg:size-[34rem]" />
        <p className="relative flex items-center gap-3 text-lg font-semibold tracking-tight">
          <Box className="size-8" />
          Shop Stock
        </p>
        <p className="relative mt-3 text-balance text-brand-soft lg:mt-0 lg:max-w-sm lg:text-3xl lg:leading-snug lg:font-semibold lg:tracking-tight lg:text-white">
          Stock out in the morning, counted in the evening.
        </p>
      </header>
      <main className="flex flex-1 justify-center px-6 py-10 lg:items-center">
        <div className="w-full max-w-sm">
          <h1 className="mb-6 text-2xl font-semibold tracking-tight">Log in</h1>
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
            <PasswordField
              label="Password"
              autoComplete="current-password"
              error={errors.password?.message}
              {...form.register('password')}
            />
            <Button type="submit" busy={isSubmitting} className="w-full">
              Log in
            </Button>
          </form>
          <p className="mt-6 text-sm text-muted">
            Forgot your password? Ask the shop owner to reset it.
          </p>
        </div>
      </main>
    </div>
  );
}

/** The box from the browser tab's icon (public/favicon.svg). */
const Box = ({ className }: { className: string }) => (
  <svg viewBox="6 6 20 20" aria-hidden="true" className={className}>
    <path
      d="M8 12l8-4 8 4v8l-8 4-8-4zM8 12l8 4 8-4M16 16v8"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  </svg>
);
