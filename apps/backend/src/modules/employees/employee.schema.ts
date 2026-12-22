import { z } from 'zod';
import { pagingQuery } from '../../lib/pagination.js';

/** Blank text from a form field means "nothing", so it becomes null. */
const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

const fullName = z.string().trim().min(1, 'Name is required').max(100, 'Name is too long');

/** "90000 00001" and "90000-00001" are the same number: spaces, dashes and
 *  brackets are removed before checking and storing. */
const phone = z
  .string()
  .transform((s) => s.replace(/[\s\-()]/g, ''))
  .pipe(z.string().regex(/^\+?\d{7,15}$/, 'Enter a valid phone number (7 to 15 digits)'));

const email = z.preprocess(
  (v) => blankToNull(typeof v === 'string' ? v.trim() : v),
  z.email('Enter a valid email address').max(200).nullable(),
);

const address = z.preprocess(
  (v) => blankToNull(typeof v === 'string' ? v.trim() : v),
  z.string().max(300, 'Address is too long').nullable(),
);

/** A real calendar date written YYYY-MM-DD, turned into a Date at UTC midnight. */
const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine(
    (s) => {
      const d = new Date(`${s}T00:00:00.000Z`);
      // "2026-02-30" gives an Invalid Date, which must be refused, not crash.
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
    },
    { message: 'That date does not exist' },
  )
  .transform((s) => new Date(`${s}T00:00:00.000Z`));

export const createEmployeeBody = z.object({
  fullName,
  phone,
  joinedOn: dateOnly,
  email: email.optional(),
  address: address.optional(),
});

export const updateEmployeeBody = z
  .object({
    fullName: fullName.optional(),
    phone: phone.optional(),
    joinedOn: dateOnly.optional(),
    email: email.optional(),
    address: address.optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: 'Send at least one field to change',
  });

export const listEmployeesQuery = pagingQuery.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  sort: z.enum(['name', 'code', 'joinedOn']).default('name'),
});

const temporaryPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters');

export const createLoginBody = z.object({
  login: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{3,50}$/, 'Login must be 3-50 characters: letters, digits, . - _'),
  temporaryPassword,
});

export const resetPasswordBody = z.object({ temporaryPassword });

export type CreateEmployeeBody = z.infer<typeof createEmployeeBody>;
export type UpdateEmployeeBody = z.infer<typeof updateEmployeeBody>;
export type ListEmployeesQuery = z.infer<typeof listEmployeesQuery>;
export type CreateLoginBody = z.infer<typeof createLoginBody>;
export type ResetPasswordBody = z.infer<typeof resetPasswordBody>;
