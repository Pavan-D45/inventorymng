/** Recognises database errors that services want to answer in their own words. */
import { Prisma } from '../generated/prisma/client.js';

/** True when an INSERT/UPDATE broke a UNIQUE rule (Prisma code P2002). */
export const isUniqueViolation = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/** True when a DELETE/UPDATE broke a FOREIGN KEY rule (Prisma code P2003). */
export const isForeignKeyViolation = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003';
