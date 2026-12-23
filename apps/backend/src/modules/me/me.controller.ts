/**
 * The employee's own data (US-25). The employee id is taken from the token and
 * nowhere else (BR-15), so there is nothing in the request to tamper with.
 */
import type { Request, Response } from 'express';
import type { MyAllocationDto, MyReturnDto } from '@em/shared';
import { forbidden } from '../../lib/errors.js';
import { idParam } from '../../lib/validation.js';
import { listAllocationsQuery } from '../allocations/allocation.schema.js';
import { getAllocation, listAllocations } from '../allocations/allocation.service.js';
import { getEmployee, getHeldStock } from '../employees/employee.service.js';
import { listReturnsQuery } from '../returns/return.schema.js';
import { getReturn, listReturns } from '../returns/return.service.js';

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
