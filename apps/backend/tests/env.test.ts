import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

const SECRET = 'a-test-secret-that-is-at-least-32-characters';

describe('environment configuration', () => {
  it('applies defaults when only DATABASE_URL is given', () => {
    const env = parseEnv({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      JWT_SECRET: SECRET,
    });

    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173']);
  });

  it('splits CORS_ORIGINS on commas and trims spaces', () => {
    const env = parseEnv({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      JWT_SECRET: SECRET,
      CORS_ORIGINS: 'http://a.test, http://b.test ,',
    });

    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
  });

  it('lists every problem when the configuration is invalid', () => {
    const run = () => parseEnv({ DATABASE_URL: 'mysql://x', PORT: 'abc', JWT_SECRET: SECRET });

    expect(run).toThrow(/- DATABASE_URL: DATABASE_URL must start with postgresql:\/\//);
    expect(run).toThrow(/- PORT: /);
  });

  it('refuses a missing or short JWT_SECRET', () => {
    const db = 'postgresql://u:p@localhost:5432/db';

    expect(() => parseEnv({ DATABASE_URL: db })).toThrow(/JWT_SECRET/);
    expect(() => parseEnv({ DATABASE_URL: db, JWT_SECRET: 'short' })).toThrow(
      /at least 32 characters/,
    );
  });

  it('requires DATABASE_URL', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });
});
