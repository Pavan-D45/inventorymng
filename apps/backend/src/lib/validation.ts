/** Small validation pieces shared by several modules. */
import { z } from 'zod';

/** `/something/:id` where id must be a UUID. */
export const idParam = z.object({ id: z.uuid() });

/** Treat "%" and "_" typed by a user as plain characters in LIKE searches. */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);
