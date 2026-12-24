/** The building blocks every screen uses, so they all look and behave the same. */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { errorMessage } from '../lib/api';
import { formatNumber } from '../lib/format';

const buttonLook = {
  primary: 'bg-brand text-white hover:bg-brand-dark',
  secondary: 'border border-line bg-white text-ink hover:bg-page',
  danger: 'bg-bad text-white hover:brightness-90',
  quiet: 'text-brand underline-offset-2 hover:underline',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof buttonLook;
  /** Shows that work is going on and refuses further clicks (NFR-17). */
  busy?: boolean;
}

export function buttonClass(look: keyof typeof buttonLook = 'primary') {
  const size = look === 'quiet' ? 'px-1 py-1' : 'px-4 py-2';
  return `inline-flex min-h-10 items-center justify-center rounded-md text-sm font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${size} ${buttonLook[look]}`;
}

export function Button({ look, busy = false, children, className = '', ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={busy || rest.disabled}
      aria-busy={busy}
      className={`${buttonClass(look)} ${className}`}
    >
      {busy ? 'Please wait…' : children}
    </button>
  );
}

export const inputClass =
  'min-h-10 w-full rounded-md border border-line bg-white px-3 py-2 text-sm aria-[invalid=true]:border-bad';

interface FieldProps {
  label: string;
  error?: string | undefined;
  hint?: string;
}

/** A labelled text box. Spread react-hook-form's register() into it. */
export function TextField({
  label,
  error,
  hint,
  ...rest
}: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-note` : undefined}
        className={inputClass}
        {...rest}
      />
      <FieldNote id={`${id}-note`} error={error} hint={hint} />
    </div>
  );
}

/** A password box that can show what was typed, which helps most on a phone. */
export function PasswordField({
  label,
  error,
  ...rest
}: Omit<FieldProps, 'hint'> & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-note` : undefined}
          autoCapitalize="none"
          spellCheck={false}
          {...rest}
          className={`${inputClass} pr-16`}
          type={shown ? 'text' : 'password'}
        />
        <button
          type="button"
          onClick={() => setShown(!shown)}
          className="absolute inset-y-0 right-0 rounded-md px-3 text-sm font-medium text-brand hover:underline"
        >
          {shown ? 'Hide' : 'Show'} <span className="sr-only">password</span>
        </button>
      </div>
      <FieldNote id={`${id}-note`} error={error} />
    </div>
  );
}

export function SelectField({
  label,
  error,
  hint,
  children,
  ...rest
}: FieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-note` : undefined}
        className={inputClass}
        {...rest}
      >
        {children}
      </select>
      <FieldNote id={`${id}-note`} error={error} hint={hint} />
    </div>
  );
}

function FieldNote({
  id,
  error,
  hint,
}: {
  id: string;
  error?: string | undefined;
  hint?: string | undefined;
}) {
  if (!error && !hint) return null;
  return (
    <p id={id} className={`mt-1 text-sm ${error ? 'text-bad' : 'text-muted'}`}>
      {error ?? hint}
    </p>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-line bg-white ${className}`}>{children}</section>
  );
}

export function Alert({ tone, children }: { tone: 'bad' | 'warn'; children: ReactNode }) {
  const look = tone === 'bad' ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn';
  return (
    <div role="alert" className={`rounded-md px-4 py-3 text-sm font-medium ${look}`}>
      {children}
    </div>
  );
}

export const ErrorAlert = ({ error }: { error: unknown }) =>
  error ? <Alert tone="bad">{errorMessage(error)}</Alert> : null;

export function Tag({
  tone = 'plain',
  children,
}: {
  tone?: 'plain' | 'good' | 'warn' | 'bad';
  children: ReactNode;
}) {
  const look = {
    plain: 'bg-page text-muted',
    good: 'bg-brand-soft text-brand',
    warn: 'bg-warn-soft text-warn',
    bad: 'bg-bad-soft text-bad',
  }[tone];
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${look}`}>
      {children}
    </span>
  );
}

// ---------------------------------------------------------------- tables

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  /** Numbers line up on the right. */
  right?: boolean;
}

export function Table<T>({
  columns,
  rows,
  rowKey,
  caption,
  footer,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Read out by screen readers. */
  caption: string;
  footer?: ReactNode;
}) {
  const align = (c: Column<T>) => (c.right ? 'text-right' : 'text-left');
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-muted">
            {columns.map((c) => (
              <th key={c.header} scope="col" className={`px-4 py-3 font-medium ${align(c)}`}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-line last:border-0">
              {columns.map((c) => (
                <td key={c.header} className={`px-4 py-3 align-middle ${align(c)}`}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer && <tfoot className="border-t-2 border-line font-semibold">{footer}</tfoot>}
      </table>
    </div>
  );
}

interface QueryLike<T> {
  data: T | undefined;
  error: unknown;
  isPending: boolean;
}

/** Loading, failed, or ready: the same three states on every screen. */
export function Loaded<T>({
  query,
  children,
}: {
  query: QueryLike<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) {
    return (
      <div className="p-4">
        <ErrorAlert error={query.error} />
      </div>
    );
  }
  return (
    <div role="status" className="space-y-3 p-4">
      <span className="sr-only">Loading…</span>
      {[1, 2, 3].map((n) => (
        <div key={n} className="h-5 animate-pulse rounded bg-page motion-reduce:animate-none" />
      ))}
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="px-4 py-10 text-center text-sm text-muted">{children}</p>
);

export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last === 1) return null;
  return (
    <nav
      aria-label="Pages"
      className="flex items-center justify-between border-t border-line px-4 py-3 text-sm"
    >
      <Button look="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span>
        Page {page} of {last} ({formatNumber(total)} in total)
      </span>
      <Button look="secondary" disabled={page >= last} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </nav>
  );
}

// ---------------------------------------------------------------- dialog

/**
 * The browser's own <dialog>: it keeps the keyboard inside, closes on Escape
 * and returns focus afterwards. Show it by rendering it.
 */
export function Dialog({
  title,
  onClose,
  busy = false,
  children,
}: {
  title: string;
  onClose: () => void;
  /** While saving, the dialog cannot be closed. */
  busy?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-lg bg-white p-6 text-ink shadow-xl"
    >
      <h2 id={titleId} className="mb-4 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  );
}

export const DialogButtons = ({ children }: { children: ReactNode }) => (
  <div className="mt-6 flex flex-wrap justify-end gap-2">{children}</div>
);
