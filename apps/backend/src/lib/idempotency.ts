/**
 * Idempotency keys (BR-14, ADR-12).
 *
 * The screen invents a random key when the confirmation dialog opens and sends
 * it as the `Idempotency-Key` header. Pressing "Save" twice, or a retry after a
 * dropped connection, sends the SAME key; the server then recognises the key
 * and returns the first result instead of doing the work again.
 */
import type { Request } from 'express';
import { z } from 'zod';
import { AppError } from './errors.js';

const key = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._:-]{8,100}$/);

export function readIdempotencyKey(req: Request): string {
  const raw = req.header('Idempotency-Key');
  if (raw === undefined) {
    throw new AppError(
      400,
      'IDEMPOTENCY_KEY_REQUIRED',
      'The Idempotency-Key header is required for this request',
    );
  }
  const parsed = key.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(
      400,
      'IDEMPOTENCY_KEY_INVALID',
      'Idempotency-Key must be 8 to 100 characters: letters, digits, . _ : -',
    );
  }
  return parsed.data;
}
