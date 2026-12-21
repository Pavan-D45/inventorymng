/**
 * Password hashing with argon2id.
 *
 * A password is never stored, only a hash: a one-way scramble. Checking a
 * login means hashing what was typed and comparing. Even someone who steals
 * the database cannot read the passwords back.
 *
 * argon2id is deliberately slow and memory-hungry, so guessing millions of
 * passwords is expensive. Settings follow OWASP's minimum recommendation
 * (19 MiB memory, 2 passes, 1 thread).
 */
import { hash, verify } from '@node-rs/argon2';

const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  try {
    return await verify(storedHash, password);
  } catch {
    // A malformed stored hash must never crash a login or let anyone in.
    return false;
  }
}

/**
 * A real hash of a value nobody knows. When the login does not exist we still
 * verify against this, so "unknown login" takes as long as "wrong password"
 * and response time does not reveal which logins exist.
 */
let decoy: Promise<string> | undefined;
export function verifyAgainstDecoy(password: string): Promise<boolean> {
  decoy ??= hashPassword('decoy-password-never-matches');
  return decoy.then((h) => verifyPassword(h, password));
}
