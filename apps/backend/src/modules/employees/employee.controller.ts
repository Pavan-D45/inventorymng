import type { Request, Response } from 'express';
import { idParam } from '../../lib/validation.js';
import {
  createEmployeeBody,
  createLoginBody,
  listEmployeesQuery,
  resetPasswordBody,
  updateEmployeeBody,
} from './employee.schema.js';
import * as service from './employee.service.js';

export async function list(req: Request, res: Response) {
  res.json(await service.listEmployees(listEmployeesQuery.parse(req.query)));
}

export async function getOne(req: Request, res: Response) {
  res.json(await service.getEmployee(idParam.parse(req.params).id));
}

export async function getStock(req: Request, res: Response) {
  res.json(await service.getHeldStock(idParam.parse(req.params).id));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createEmployee(createEmployeeBody.parse(req.body)));
}

export async function update(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  res.json(await service.updateEmployee(id, updateEmployeeBody.parse(req.body)));
}

export async function createLogin(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  res.status(201).json(await service.createLogin(id, createLoginBody.parse(req.body)));
}

export async function resetPassword(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  await service.resetPassword(id, resetPasswordBody.parse(req.body));
  res.status(204).end();
}
