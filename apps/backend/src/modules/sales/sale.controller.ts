import type { Request, Response } from 'express';
import { listSalesQuery, salesSummaryQuery } from './sale.schema.js';
import * as service from './sale.service.js';

export async function list(req: Request, res: Response) {
  res.json(await service.listSales(listSalesQuery.parse(req.query)));
}

export async function summary(req: Request, res: Response) {
  res.json(await service.summariseSales(salesSummaryQuery.parse(req.query)));
}
