/**
 * Login tokens (JWT, signed with HS256).
 *
 * A token is a small signed note: "user X, role R, token version V, valid
 * until T". The server signs it with JWT_SECRET; anyone can read it, nobody
 * can alter it without the signature breaking.
 *
 * The role inside is only a hint: authenticate() reloads the user from the
 * database on every request, so a deactivated account or a role change takes
 * effect immediately (ADR-07).
 */
import { SignJWT, jwtVerify } from 'jose';
import { env } from '../../config/env.js';

const ISSUER = 'analytix-api';
const AUDIENCE = 'analytix-clients';
/** Sessions last 12 hours (NFR-04). */
export const TOKEN_LIFETIME_SECONDS = 12 * 60 * 60;

const key = new TextEncoder().encode(env.JWT_SECRET);

export interface TokenClaims {
  userId: string;
  tokenVersion: number;
}

export async function signToken(
  userId: string,
  role: string,
  tokenVersion: number,
): Promise<{ token: string; expiresAt: Date }> {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + TOKEN_LIFETIME_SECONDS;
  const token = await new SignJWT({ role, ver: tokenVersion })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(key);
  return { token, expiresAt: new Date(exp * 1000) };
}

/** Returns the claims, or null for ANY problem (bad signature, expired, malformed). */
export async function verifyToken(token: string): Promise<TokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (typeof payload.sub !== 'string' || typeof payload.ver !== 'number') return null;
    return { userId: payload.sub, tokenVersion: payload.ver };
  } catch {
    return null;
  }
}
