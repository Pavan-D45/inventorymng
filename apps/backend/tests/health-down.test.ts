/**
 * Simulates a database outage by replacing the Prisma client with a fake
 * whose query always fails. vi.mock applies to this file only.
 */
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/config/prisma.js', () => ({
  prisma: { $queryRaw: vi.fn().mockRejectedValue(new Error('connection refused')) },
}));

const { createApp } = await import('../src/app.js');

describe('GET /api/health with the database down', () => {
  it('answers 503 degraded instead of crashing', async () => {
    const res = await request(createApp()).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', database: 'down' });
  });
});
