import type { Request, Response } from 'express';
import { idParam } from '../../lib/validation.js';
import { createCategoryBody, listCategoriesQuery, updateCategoryBody } from './category.schema.js';
import * as service from './category.service.js';

export async function list(req: Request, res: Response) {
  res.json(await service.listCategories(listCategoriesQuery.parse(req.query)));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createCategory(createCategoryBody.parse(req.body)));
}

export async function update(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  res.json(await service.updateCategory(id, updateCategoryBody.parse(req.body)));
}
