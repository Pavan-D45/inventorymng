import type { Request, Response } from 'express';
import { unauthorized } from '../../lib/errors.js';
import { adjustmentBody, movementsQuery, receiptBody, stockEntryBody } from './inventory.schema.js';
import * as intake from './intake.service.js';
import { listMovements } from './movement.service.js';

const userId = (req: Request) => {
  if (!req.auth) throw unauthorized();
  return req.auth.userId;
};

export async function openingStock(req: Request, res: Response) {
  res.status(201).json(await intake.openingStock(stockEntryBody.parse(req.body), userId(req)));
}

export async function receive(req: Request, res: Response) {
  res.status(201).json(await intake.receiveStock(receiptBody.parse(req.body), userId(req)));
}

export async function adjust(req: Request, res: Response) {
  res.status(201).json(await intake.adjustStock(adjustmentBody.parse(req.body), userId(req)));
}

export async function movements(req: Request, res: Response) {
  res.json(await listMovements(movementsQuery.parse(req.query)));
}
