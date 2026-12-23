import type { Request, Response } from 'express';
import { unauthorized } from '../../lib/errors.js';
import { readIdempotencyKey } from '../../lib/idempotency.js';
import { idParam } from '../../lib/validation.js';
import { createReturnBody, listReturnsQuery } from './return.schema.js';
import * as service from './return.service.js';

export async function create(req: Request, res: Response) {
  const key = readIdempotencyKey(req);
  const body = createReturnBody.parse(req.body);
  if (!req.auth) throw unauthorized();
  const { returned, replayed } = await service.createReturn(body, key, req.auth.userId);
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json(returned);
}

export async function list(req: Request, res: Response) {
  res.json(await service.listReturns(listReturnsQuery.parse(req.query)));
}

export async function getOne(req: Request, res: Response) {
  res.json(await service.getReturn(idParam.parse(req.params).id));
}
