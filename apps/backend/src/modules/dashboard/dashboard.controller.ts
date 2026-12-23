import type { Request, Response } from 'express';
import { unauthorized } from '../../lib/errors.js';
import { getDashboard } from './dashboard.service.js';

export async function show(req: Request, res: Response) {
  if (!req.auth) throw unauthorized();
  res.json(await getDashboard(req.auth));
}
