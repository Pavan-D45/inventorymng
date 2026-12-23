/**
 * Makes a shop stock entry happen once (BR-14).
 *
 * An entry has no document of its own (unlike an allocation), so its key is
 * kept in stock_entries. The row is written FIRST, inside the transaction. A
 * twin request with the same key waits on the unique index until the first one
 * finishes: if that succeeded, the twin gets its result; if it was refused, its
 * row disappears with the rollback and the twin does the work itself.
 */
import { createHash } from 'node:crypto';
import type { StockEntryResult } from '@em/shared';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { isUniqueViolation } from '../../lib/db-errors.js';
import { conflict } from '../../lib/errors.js';
import { uuidv7 } from '../../lib/ids.js';

export interface EntryOutcome {
  entry: StockEntryResult;
  /** True when this was a repeat of an earlier request (same Idempotency-Key). */
  replayed: boolean;
}

export async function saveOnce(
  /** What makes two requests "the same": the kind of entry and everything in it. */
  request: { type: StockEntryResult['type']; body: unknown },
  idempotencyKey: string,
  userId: string,
  work: (tx: Prisma.TransactionClient, batchId: string) => Promise<StockEntryResult>,
): Promise<EntryOutcome> {
  const requestHash = createHash('sha256').update(JSON.stringify(request)).digest('hex');
  try {
    const entry = await prisma.$transaction(async (tx) => {
      const batchId = uuidv7();
      await tx.stockEntry.create({
        data: { id: batchId, idempotencyKey, requestHash, result: {}, createdById: userId },
      });
      const result = await work(tx, batchId);
      await tx.stockEntry.update({
        where: { id: batchId },
        data: { result: result as unknown as Prisma.InputJsonObject },
      });
      return result;
    });
    return { entry, replayed: false };
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const first = await prisma.stockEntry.findUnique({ where: { idempotencyKey } });
    if (!first) throw err;
    if (first.requestHash !== requestHash) {
      throw conflict(
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used for a different request',
      );
    }
    return { entry: first.result as unknown as StockEntryResult, replayed: true };
  }
}
