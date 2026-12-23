/**
 * Every user story and business rule has at least one automated test (NFR-22).
 * Reads the IDs from the requirements document and looks for them in the tests,
 * so a rule added later without a test fails here.
 */
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const requirements = readFileSync(`${root}docs/stage-01-requirements.md`, 'utf8');

const ids = [
  // "**US-19 Allocate stock**" and "| BR-09 | An employee cannot ..."
  ...requirements.matchAll(/^(?:\*\*|\| )((?:US|BR)-\d{2})\b/gm),
].map((m) => m[1]!);

it('finds the stories and rules in the document', () => {
  expect(ids.filter((id) => id.startsWith('US')).length).toBeGreaterThanOrEqual(28);
  expect(ids.filter((id) => id.startsWith('BR')).length).toBeGreaterThanOrEqual(20);
});

it('every story and rule is named by a test', () => {
  // The titles of tests only: a mention in a comment proves nothing.
  const titles = globSync('apps/backend/tests/**/*.test.ts', { cwd: root })
    .flatMap((file) => readFileSync(`${root}${file}`, 'utf8').split('\n'))
    .filter((line) => /\b(describe|it)(\.each)?\(|^\s*['"`]/.test(line))
    .join('\n');

  expect(ids.filter((id) => !titles.includes(id))).toEqual([]);
});
