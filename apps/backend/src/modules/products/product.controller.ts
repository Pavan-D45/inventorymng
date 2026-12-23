import type { Request, Response } from 'express';
import { unauthorized } from '../../lib/errors.js';
import { idParam } from '../../lib/validation.js';
import { createProductBody, listProductsQuery, updateProductBody } from './product.schema.js';
import * as service from './product.service.js';

export async function list(req: Request, res: Response) {
  if (!req.auth) throw unauthorized();
  res.json(await service.listProducts(req.auth, listProductsQuery.parse(req.query)));
}

export async function getOne(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  res.json(await service.getProduct(id));
}

export async function create(req: Request, res: Response) {
  if (!req.auth) throw unauthorized();
  const body = createProductBody.parse(req.body);
  res.status(201).json(await service.createProduct(body, req.auth.userId));
}

export async function update(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  res.json(await service.updateProduct(id, updateProductBody.parse(req.body)));
}

export async function remove(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  await service.deleteProduct(id);
  res.status(204).end();
}
