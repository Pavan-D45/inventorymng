/** Finding things the way a person does: by the words on the screen. */
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, type Browser, type Page } from '@playwright/test';

export const phone = { width: 360, height: 740 };
export const laptop = { width: 1280, height: 800 };

/** Someone with their own browser. Any crash inside the page is remembered. */
export async function openBrowserFor(
  browser: Browser,
  viewport: { width: number; height: number },
  crashes: string[],
): Promise<Page> {
  const context = await browser.newContext({ viewport, hasTouch: viewport === phone });
  context.setDefaultTimeout(10_000);
  const page = await context.newPage();
  page.on('pageerror', (e) => crashes.push(e.message));
  return page;
}

export async function logIn(page: Page, login: string, password: string) {
  await page.goto('/');
  await page.getByLabel('Login').fill(login);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

/** Uses the menu, or on an employee's phone the tabs. */
export const goTo = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click();

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const dialogButton = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('button', { name, exact: true });

/** The number under a column header, in the row of a product or person. */
export async function expectCell(
  page: Page,
  table: string,
  row: string,
  column: string,
  value: string,
) {
  const t = page.getByRole('table', { name: table, exact: true });
  const headers = t.getByRole('columnheader');
  await expect(headers.filter({ hasText: column }).first()).toBeVisible();
  const index = (await headers.allTextContents()).indexOf(column);
  expect(index, `column "${column}" in "${table}"`).toBeGreaterThanOrEqual(0);
  const line = t.getByRole('row').filter({ hasText: row });
  await expect(line.getByRole('cell').nth(index)).toHaveText(value);
}

/** One of the figures shown as a name with its value below: "Cash", "Units with staff"... */
export const expectFigure = (page: Page, name: string, value: string) =>
  expect(
    page
      .locator('dl > div')
      .filter({ has: page.getByRole('term').getByText(name, { exact: true }) })
      .getByRole('definition'),
  ).toHaveText(value);

export const expectMessage = (page: Page, text: string | RegExp) =>
  expect(page.getByRole('status').getByText(text)).toBeVisible();

/** Nothing may stick out sideways on a phone (NFR-14). */
export async function expectNoSidewaysScroll(page: Page) {
  const [content, screen] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(content, `width of ${page.url()}`).toBeLessThanOrEqual(screen!);
}

/** Runs a command of apps/backend/scripts/e2e.ts on the test database. */
export function onServer(command: 'next-day' | 'audit') {
  execSync(`npx tsx --env-file-if-exists=.env scripts/e2e.ts ${command}`, {
    cwd: fileURLToPath(new URL('../../backend', import.meta.url)),
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, LOG_LEVEL: 'warn' },
  });
}
