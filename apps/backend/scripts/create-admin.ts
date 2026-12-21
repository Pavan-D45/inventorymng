/**
 * Creates the first admin account (or another admin) from the command line.
 *
 *   npm run admin:create -- owner
 *
 * The password is typed at a hidden prompt, so it never appears on screen, in
 * shell history, in a file, or in a chat. Only the login name is an argument.
 * Why not put an admin in the seed file? A seed is committed to Git; a
 * password in it would be in every copy of the repository forever.
 */
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { prisma } from '../src/config/prisma.js';
import { hashPassword } from '../src/modules/auth/password.js';

let muted = false;
const output = new Writable({
  write(chunk, _enc, done) {
    if (!muted) process.stdout.write(chunk);
    done();
  },
});

function ask(question: string, hidden = false): Promise<string> {
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    process.stdout.write(question);
    muted = hidden;
    rl.question('', (answer) => {
      muted = false;
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function main() {
  const login = (process.argv[2] ?? (await ask('Login name for the new admin: '))).trim();
  if (!/^[A-Za-z0-9._-]{3,50}$/.test(login)) {
    throw new Error('Login must be 3-50 characters: letters, digits, dot, dash, underscore.');
  }
  const existing = await prisma.user.findUnique({ where: { login } });
  if (existing) throw new Error(`The login "${login}" already exists.`);

  const password = await ask('Password (min 8 characters, hidden): ', true);
  const again = await ask('Repeat the password: ', true);
  if (password !== again) throw new Error('The two passwords do not match.');
  if (password.length < 8 || password.length > 128) {
    throw new Error('Password must be 8-128 characters.');
  }

  await prisma.user.create({
    data: { login, passwordHash: await hashPassword(password), role: 'ADMIN' },
  });
  console.log(`Admin "${login}" created. You can now log in.`);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
