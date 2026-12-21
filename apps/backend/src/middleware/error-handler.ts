/**
 * The last middleware in the chain. Every error thrown anywhere in a request
 * ends up here and is turned into the standard error body:
 *
 *   { "error": { "code", "message", "details"?, "requestId" } }
 *
 * Express 5 passes errors from async handlers here automatically, so route
 * code can simply `throw`.
 */
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { ApiErrorBody } from '@em/shared';
import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../lib/errors.js';

function body(code: string, message: string, requestId: unknown, details?: unknown): ApiErrorBody {
  return {
    error: {
      code,
      message,
      ...(details !== undefined && { details }),
      ...(typeof requestId === 'string' && { requestId }),
    },
  };
}

/** Converts a known error into [status, body], or returns null if unknown. */
function translate(err: unknown, requestId: unknown): [number, ApiErrorBody] | null {
  if (err instanceof AppError) {
    return [err.status, body(err.code, err.message, requestId, err.details)];
  }

  // Request body/query failed validation.
  if (err instanceof ZodError) {
    const fields = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return [400, body('VALIDATION_ERROR', 'Some fields are invalid', requestId, fields)];
  }

  // Malformed JSON in the request body (thrown by express.json()).
  if (err instanceof SyntaxError && (err as { type?: string }).type === 'entity.parse.failed') {
    return [400, body('INVALID_JSON', 'Request body is not valid JSON', requestId)];
  }
  if ((err as { type?: string })?.type === 'entity.too.large') {
    return [413, body('PAYLOAD_TOO_LARGE', 'Request body is too large', requestId)];
  }

  // Database errors with a known meaning. Services should check these cases
  // first and throw clearer AppErrors; this is the safety net.
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case 'P2002': // unique constraint
        return [409, body('DUPLICATE', 'A record with these details already exists', requestId)];
      case 'P2003': // foreign key
        return [
          409,
          body('IN_USE', 'This record is linked to other records and cannot be changed', requestId),
        ];
      case 'P2025': // record not found
        return [404, body('NOT_FOUND', 'Record not found', requestId)];
    }
  }

  return null;
}

export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  // If the response is already being sent, let Express close the connection.
  if (res.headersSent) return next(err);

  const requestId = req.id;
  const known = translate(err, requestId);
  if (known) {
    const [status, payload] = known;
    req.log.warn({ code: payload.error.code, status }, payload.error.message);
    res.status(status).json(payload);
    return;
  }

  // Unknown error = a bug. Log everything, reveal nothing to the client.
  req.log.error({ err }, 'Unhandled error');
  res
    .status(500)
    .json(body('INTERNAL_ERROR', 'Something went wrong. Please try again.', requestId));
};

/** Any /api request that matched no route. */
export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json(body('ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`, req.id));
};
