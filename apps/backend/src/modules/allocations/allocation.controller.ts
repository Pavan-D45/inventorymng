import type { Request, Response } from 'express';
import { unauthorized } from '../../lib/errors.js';
import { readIdempotencyKey } from '../../lib/idempotency.js';
import { idParam } from '../../lib/validation.js';
import {
  cancelAllocationBody,
  createAllocationBody,
  listAllocationsQuery,
} from './allocation.schema.js';
import * as service from './allocation.service.js';

const userId = (req: Request) => {
  if (!req.auth) throw unauthorized();
  return req.auth.userId;
};

export async function create(req: Request, res: Response) {
  const key = readIdempotencyKey(req);
  const body = createAllocationBody.parse(req.body);
  const { allocation, replayed } = await service.createAllocation(body, key, userId(req));
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json(allocation);
}

export async function cancel(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  res.json(await service.cancelAllocation(id, cancelAllocationBody.parse(req.body), userId(req)));
}

export async function list(req: Request, res: Response) {
  res.json(await service.listAllocations(listAllocationsQuery.parse(req.query)));
}

export async function getOne(req: Request, res: Response) {
  res.json(await service.getAllocation(idParam.parse(req.params).id));
}
