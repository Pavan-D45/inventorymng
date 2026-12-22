/**
 * Readable numbers: EMP-0001, ALC-000001, RET-000001.
 *
 * "Highest number + 1" is a classic bug: two requests at the same moment both
 * read 7 and both write 8. Here the database does the increment in ONE
 * statement and locks the counter row until our transaction ends, so the next
 * request waits its turn. If our transaction fails and rolls back, the number
 * is released too, so failures leave no gaps.
 */
import type { Prisma } from '../generated/prisma/client.js';

export async function nextNumber(tx: Prisma.TransactionClient, series: string): Promise<number> {
  const rows = await tx.$queryRaw<{ last_value: number }[]>`
    INSERT INTO document_counters (series, last_value) VALUES (${series}, 1)
    ON CONFLICT (series) DO UPDATE SET last_value = document_counters.last_value + 1
    RETURNING last_value`;
  const row = rows[0];
  if (!row) throw new Error(`Could not allocate a number for series ${series}`);
  return row.last_value;
}

/** formatCode('EMP', 7, 4) -> "EMP-0007". Grows past the width, never truncates. */
export const formatCode = (prefix: string, value: number, width: number) =>
  `${prefix}-${String(value).padStart(width, '0')}`;
