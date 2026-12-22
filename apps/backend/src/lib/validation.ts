/** Small validation pieces shared by several modules. */
import { z } from 'zod';

/** `/something/:id` where id must be a UUID. */
export const idParam = z.object({ id: z.uuid() });

/** Treat "%" and "_" typed by a user as plain characters in LIKE searches. */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** A real calendar date written YYYY-MM-DD (rejects "2026-02-30" and "yesterday"). */
export const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, 'That date does not exist');
