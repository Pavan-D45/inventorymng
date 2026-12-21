/**
 * HTTP layer for auth: read the request, call the service, write the response.
 * No business rules and no database access here.
 */
import type { Request, Response } from 'express';
import { unauthorized } from '../../lib/errors.js';
import { changePasswordBody, loginBody } from './auth.schema.js';
import * as authService from './auth.service.js';

function userId(req: Request): string {
  if (!req.auth) throw unauthorized();
  return req.auth.userId;
}

export async function login(req: Request, res: Response) {
  const body = loginBody.parse(req.body);
  res.json(await authService.login(body));
}

export async function me(req: Request, res: Response) {
  res.json(await authService.getMe(userId(req)));
}

export async function changePassword(req: Request, res: Response) {
  const body = changePasswordBody.parse(req.body);
  res.json(await authService.changePassword(userId(req), body));
}

/** Plain logout: the device discards its token. Nothing to do on the server. */
export function logout(_req: Request, res: Response) {
  res.status(204).end();
}

export async function logoutAll(req: Request, res: Response) {
  await authService.logoutEverywhere(userId(req));
  res.status(204).end();
}
