/** Add or edit an employee, create their login, reset their password. */
import type { EmployeeDto } from '@em/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useToast } from '../../components/toast';
import {
  Button,
  Dialog,
  DialogButtons,
  ErrorAlert,
  SelectField,
  TextField,
} from '../../components/ui';
import { api } from '../../lib/api';
import { todayInIndia } from '../../lib/format';
import { useSave } from '../../lib/queries';

const employeeSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter a name').max(100, 'Use at most 100 characters'),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s\-()]{7,25}$/, 'Enter a phone number with 7 to 15 digits'),
  joinedOn: z.string().min(1, 'Choose the date'),
  email: z.union([z.literal(''), z.email('Enter an email address such as name@example.com')]),
  address: z.string().max(300, 'Use at most 300 characters'),
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

export function EmployeeDialog({
  employee,
  onClose,
}: {
  employee: EmployeeDto | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const form = useForm({
    resolver: zodResolver(employeeSchema),
    defaultValues: {
      fullName: employee?.fullName ?? '',
      phone: employee?.phone ?? '',
      joinedOn: employee?.joinedOn ?? todayInIndia(),
      email: employee?.email ?? '',
      address: employee?.address ?? '',
      status: employee?.status ?? 'ACTIVE',
    },
  });
  const { errors } = form.formState;
  const save = useSave(({ status, ...body }: z.infer<typeof employeeSchema>) =>
    employee
      ? api(`/employees/${employee.id}`, { method: 'PATCH', body: { ...body, status } })
      : api('/employees', { method: 'POST', body }),
  );
  const submit = form.handleSubmit((v) =>
    save.mutate(v, {
      onSuccess: () => {
        toast(employee ? 'Employee saved' : 'Employee added');
        onClose();
      },
    }),
  );
  return (
    <Dialog
      title={employee ? `Edit ${employee.code}` : 'Add employee'}
      onClose={onClose}
      busy={save.isPending}
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <ErrorAlert error={save.error} />
        <TextField
          label="Full name"
          autoFocus
          error={errors.fullName?.message}
          {...form.register('fullName')}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Phone"
            type="tel"
            error={errors.phone?.message}
            {...form.register('phone')}
          />
          <TextField
            label="Joined on"
            type="date"
            error={errors.joinedOn?.message}
            {...form.register('joinedOn')}
          />
        </div>
        <TextField
          label="Email (optional)"
          type="email"
          error={errors.email?.message}
          {...form.register('email')}
        />
        <TextField
          label="Address (optional)"
          error={errors.address?.message}
          {...form.register('address')}
        />
        {employee && (
          <SelectField
            label="Status"
            hint="An inactive employee cannot log in or receive stock"
            {...form.register('status')}
          >
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </SelectField>
        )}
        <DialogButtons>
          <Button look="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            {employee ? 'Save changes' : 'Add employee'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

const loginSchema = z.object({
  login: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{3,50}$/, 'Use 3 to 50 letters, digits, dots, dashes or underscores'),
  temporaryPassword: z
    .string()
    .min(8, 'Use at least 8 characters')
    .max(128, 'Use at most 128 characters'),
});

export function LoginDialog({ employee, onClose }: { employee: EmployeeDto; onClose: () => void }) {
  const toast = useToast();
  const isReset = employee.login !== null;
  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { login: employee.login ?? '', temporaryPassword: '' },
  });
  const { errors } = form.formState;
  const save = useSave(({ login, temporaryPassword }: z.infer<typeof loginSchema>) =>
    isReset
      ? api(`/employees/${employee.id}/reset-password`, {
          method: 'POST',
          body: { temporaryPassword },
        })
      : api(`/employees/${employee.id}/login`, {
          method: 'POST',
          body: { login, temporaryPassword },
        }),
  );
  const submit = form.handleSubmit((v) =>
    save.mutate(v, {
      onSuccess: () => {
        toast(isReset ? 'Password reset' : 'Login created');
        onClose();
      },
    }),
  );
  return (
    <Dialog
      title={
        isReset ? `Reset password: ${employee.fullName}` : `Create login: ${employee.fullName}`
      }
      onClose={onClose}
      busy={save.isPending}
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <ErrorAlert error={save.error} />
        <TextField
          label="Login"
          autoComplete="off"
          autoCapitalize="none"
          readOnly={isReset}
          autoFocus={!isReset}
          error={errors.login?.message}
          {...form.register('login')}
        />
        <TextField
          label="Temporary password"
          autoComplete="off"
          autoFocus={isReset}
          hint="Tell it to the employee. They must choose their own at the next login."
          error={errors.temporaryPassword?.message}
          {...form.register('temporaryPassword')}
        />
        <DialogButtons>
          <Button look="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            {isReset ? 'Reset password' : 'Create login'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
