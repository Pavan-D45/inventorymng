/**
 * The employee's own data (US-25). The employee id is taken from the token and
 * nowhere else (BR-15), so there is nothing in the request to tamper with.
 */
import type { Request, Response } from 'express';
import type { MyAllocationDto, MyReturnDto } from '@em/shared';
import { forbidden } from '../../lib/errors.js';
import { readIdempotencyKey } from '../../lib/idempotency.js';
import { idParam } from '../../lib/validation.js';
import { listAllocationsQuery } from '../allocations/allocation.schema.js';
import { getAllocation, listAllocations } from '../allocations/allocation.service.js';
import { getEmployee, getHeldStock } from '../employees/employee.service.js';
import { listReturnsQuery } from '../returns/return.schema.js';
import { getReturn, listReturns } from '../returns/return.service.js';
import {
  cancelSaleBody,
  createSaleBody,
  listSalesQuery,
  salesSummaryQuery,
} from '../sales/sale.schema.js';
import * as saleService from '../sales/sale.service.js';

function myId(req: Request): string {
  const id = req.auth?.employeeId;
  if (!id) throw forbidden();
  return id;
}

export async function profile(req: Request, res: Response) {
  res.json(await getEmployee(myId(req)));
}

export async function stock(req: Request, res: Response) {
  res.json(await getHeldStock(myId(req)));
}

export async function allocations(req: Request, res: Response) {
  const query = listAllocationsQuery.parse(req.query);
  // Written last, so it replaces any employeeId sent in the address.
  res.json(await listAllocations({ ...query, employeeId: myId(req) }));
}

export async function allocation(req: Request, res: Response) {
  const {
    createdBy: _createdBy,
    cancelledBy: _cancelledBy,
    ...mine
  } = await getAllocation(idParam.parse(req.params).id, myId(req));
  res.json(mine satisfies MyAllocationDto);
}

export async function returns(req: Request, res: Response) {
  const query = listReturnsQuery.parse(req.query);
  res.json(await listReturns({ ...query, employeeId: myId(req) }));
}

export async function oneReturn(req: Request, res: Response) {
  const { createdBy: _createdBy, ...mine } = await getReturn(
    idParam.parse(req.params).id,
    myId(req),
  );
  res.json(mine satisfies MyReturnDto);
}

export async function sales(req: Request, res: Response) {
  const query = listSalesQuery.parse(req.query);
  res.json(await saleService.listSales({ ...query, employeeId: myId(req) }));
}

export async function salesSummary(req: Request, res: Response) {
  const query = salesSummaryQuery.parse(req.query);
  res.json(await saleService.summariseSales({ ...query, employeeId: myId(req) }));
}

export async function recordSale(req: Request, res: Response) {
  const key = readIdempotencyKey(req);
  const body = createSaleBody.parse(req.body);
  const { sale, replayed } = await saleService.createSale(myId(req), body, key);
  if (replayed) res.setHeader('Idempotent-Replayed', 'true');
  res.status(replayed ? 200 : 201).json(sale);
}

export async function cancelSale(req: Request, res: Response) {
  const { id } = idParam.parse(req.params);
  res.json(await saleService.cancelSale(id, myId(req), cancelSaleBody.parse(req.body)));
}
