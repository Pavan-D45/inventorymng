/**
 * Paging for list endpoints: ?page=1&pageSize=25&order=asc
 * Maximum page size 100 (NFR-13) so no request can ask for the whole table.
 */
import { z } from 'zod';

export const pagingQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export type Paging = z.infer<typeof pagingQuery>;
