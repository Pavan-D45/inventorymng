/**
 * The request pipeline: unknown routes, bad JSON, request IDs, headers.
 * None of these touch the database.
 */
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

const app = createApp();

describe('API pipeline', () => {
  it('returns the standard error body for an unknown route', async () => {
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: 'No route for GET /api/does-not-exist',
        requestId: expect.any(String),
      },
    });
  });

  it('answers unknown routes under /api/v1 with the same standard error', async () => {
    const res = await request(app).get('/api/v1/nothing-here');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(res.body.error.message).toBe('No route for GET /api/v1/nothing-here');
  });

  it('keeps the health check unversioned: /api/v1/health does not exist', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('rejects malformed JSON with 400 INVALID_JSON', async () => {
    const res = await request(app)
      .post('/api/anything')
      .set('Content-Type', 'application/json')
      .send('{"name": ');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('rejects bodies over 100 KB with 413', async () => {
    const res = await request(app)
      .post('/api/anything')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ text: 'x'.repeat(110_000) }));

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns a request ID header that matches the error body', async () => {
    const res = await request(app).get('/api/nope');

    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('reuses a safe incoming X-Request-Id and replaces an unsafe one', async () => {
    const safe = await request(app).get('/api/nope').set('X-Request-Id', 'abc-123');
    expect(safe.headers['x-request-id']).toBe('abc-123');

    const unsafe = await request(app).get('/api/nope').set('X-Request-Id', '<script>');
    expect(unsafe.headers['x-request-id']).not.toBe('<script>');
  });

  it('sends security headers and hides the framework', async () => {
    const res = await request(app).get('/api/nope');

    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('allows the configured web origin and no other', async () => {
    const allowed = await request(app).get('/api/nope').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const other = await request(app).get('/api/nope').set('Origin', 'http://evil.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});
