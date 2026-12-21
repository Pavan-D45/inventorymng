import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/prisma.js';

afterAll(() => prisma.$disconnect());

describe('GET /api/health', () => {
  it('reports ok when the database is reachable', async () => {
    const res = await request(createApp()).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
    expect(typeof res.body.uptimeSeconds).toBe('number');
    expect(new Date(res.body.time).toString()).not.toBe('Invalid Date');
  });
});
