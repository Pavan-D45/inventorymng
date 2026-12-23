import type { Request, Response } from 'express';
import { unauthorized } from '../../lib/errors.js';
import { readIdempotencyKey } from '../../lib/idempotency.js';
import { adjustmentBody, movementsQuery, receiptBody, stockEntryBody } from './inventory.schema.js';
import * as intake from './intake.service.js';
import { listMovements } from './movement.service.js';
import type { EntryOutcome } from './save-once.js';

const userId = (req: Request) => {
  if (!req.auth) throw unauthorized();
  return req.auth.userId;
};

function answer(res: Response, { entry, replayed }: EntryOutcome) {
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json(entry);
}

export async function openingStock(req: Request, res: Response) {
  const key = readIdempotencyKey(req);
  answer(res, await intake.openingStock(stockEntryBody.parse(req.body), key, userId(req)));
}

export async function receive(req: Request, res: Response) {
  const key = readIdempotencyKey(req);
  answer(res, await intake.receiveStock(receiptBody.parse(req.body), key, userId(req)));
}

export async function adjust(req: Request, res: Response) {
  const key = readIdempotencyKey(req);
  answer(res, await intake.adjustStock(adjustmentBody.parse(req.body), key, userId(req)));
}

export async function movements(req: Request, res: Response) {
  res.json(await listMovements(movementsQuery.parse(req.query)));
}
