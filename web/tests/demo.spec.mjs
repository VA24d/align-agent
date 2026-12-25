import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const ids = ['shift', 'twice', 'format'];
const recorded = async (id) => readFile(new URL(`../dist/data/${id}.json`, import.meta.url), 'utf8');

/** Opens the demo and collects anything the policy blocked, any error and every address asked for. */
async function open(page) {
  const seen = { blocked: [], errors: [], urls: [] };
  await page.exposeFunction('reportViolation', (what) => seen.blocked.push(what));
  await page.addInitScript(() => {
    addEventListener('securitypolicyviolation', (e) => window.reportViolation(`${e.violatedDirective} ${e.blockedURI}`));
  });
  page.on('pageerror', (error) => seen.errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && seen.errors.push(message.text()));
  page.on('request', (request) => seen.urls.push(request.url()));
  await page.goto('./');
  await expect(page.locator('[data-demo]')).toBeVisible();
  return seen;
}

const next = (page) => page.getByRole('button', { name: 'Next', exact: true });
const align = (page) => page.getByRole('switch', { name: 'ALIGN' });
const toEnd = async (page) => {
  while ((await next(page).getAttribute('aria-disabled')) !== 'true') await next(page).click();
};

test('with ALIGN off every file ends wrong, with it on every file ends right', async ({ page }) => {
  const seen = await open(page);
  for (const [id, title] of [['shift', 'Lines shift'], ['twice', 'Applied twice'], ['format', 'Formatter rewrites']]) {
    await page.getByRole('radio', { name: title }).check();
    for (const on of [false, true]) {
      if ((await align(page).getAttribute('aria-checked')) !== String(on)) await align(page).click();
      await toEnd(page);
      const verdict = page.locator('[data-verdict]');
      await expect(verdict).toContainText(on ? 'The file is right.' : 'The file is wrong.');
      await expect(page.locator('.align.refusal')).toHaveCount(on && id === 'shift' ? 1 : 0);
      if (on) await expect(page.locator('.align.notice').first()).toContainText('[TAIL DIFF:');
      else await expect(page.locator('.align')).toHaveCount(0);
    }
  }
  expect(seen.errors).toEqual([]);
});

test('the verdict is announced on the last step', async ({ page }) => {
  await open(page);
  const announce = page.locator('[data-announce]');
  await expect(announce).not.toContainText('The file is');
  await toEnd(page);
  await expect(announce).toContainText('The file is wrong.');
  await align(page).click();
  await toEnd(page);
  await expect(announce).toContainText('The file is right.');
});

test('a run that cannot be fetched is said, and the text stays open', async ({ page }) => {
  await page.route('**/data/*.json', (route) => route.abort());
  await page.goto('./');
  await expect(page.getByRole('alert')).toContainText('The demo did not load.');
  await expect(page.locator('[data-transcript]')).toHaveAttribute('open', '');
});

test('the licence file carries the texts of what Pyodide has built in', async ({ request }) => {
  const text = await (await request.get('licenses.txt')).text();
  for (const part of ['Mozilla Public License, version 2.0', 'PYTHON SOFTWARE FOUNDATION LICENSE VERSION 2',
    'Jean-loup Gailly', 'Julian R Seward', 'Thai Open Source', 'Stefan Krah', 'Anthony Green', 'Daan Leijen', 'Rich Felker'])
    expect(text).toContain(part);
});

test('steps go forward and back', async ({ page }) => {
  await open(page);
  const position = page.locator('[data-position]');
  const file = page.locator('[data-file]');
  await expect(position).toHaveText('Start, 4 steps');
  await next(page).click();
  await next(page).click();
  await expect(position).toHaveText('Step 2 of 4');
  await expect(file).toContainText('import os');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(position).toHaveText('Step 1 of 4');
  await expect(file).not.toContainText('import os');
});

test('the replay is small, and the live size is named before anything is loaded', async ({ page }) => {
  const sizes = [];
  page.on('requestfinished', (request) => sizes.push(request.sizes().then((s) => [request.url(), s.responseBodySize])));
  await open(page);
  await page.evaluate(() => document.fonts.ready);
  await toEnd(page);
  const replay = await Promise.all(sizes);
  expect(replay.filter(([url]) => /pyodide|engine\.zip/.test(url))).toEqual([]);
  const total = replay.reduce((sum, [, size]) => sum + size, 0);
  expect(total).toBeGreaterThan(10_000);
  expect(total).toBeLessThan(300_000);

  const button = page.getByRole('button', { name: /^Run it live/ });
  const named = Number((await button.textContent()).match(/about ([\d.]+) MB/)[1]) * 1e6;
  // Hold the biggest file back, to see the progress bar while it loads.
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route('**/pyodide.asm.wasm.gz', async (route) => {
    await held;
    await route.continue();
  });
  sizes.length = 0;
  await button.click();
  await expect(page.locator('[data-progress]')).toBeVisible();
  await expect(page.locator('[data-live-status]')).toContainText('Downloading');
  await expect.poll(() => page.locator('[data-progress]').evaluate((bar) => bar.value)).toBeGreaterThan(0);
  release();
  await expect(page.locator('[data-live-status]')).toHaveAttribute('data-result', 'match', { timeout: 60_000 });
  const live = await Promise.all(sizes);
  const downloaded = live.reduce((sum, [, size]) => sum + size, 0);
  expect(downloaded).toBeLessThan(7_000_000);
  expect(Math.abs(downloaded - named)).toBeLessThan(300_000);
  // Each file came over the network once.
  const urls = live.map(([url]) => url);
  expect(urls.length).toBe(new Set(urls).size);
});

test('the live engine gives exactly the recorded output, within the security policy', async ({ page, baseURL }) => {
  const seen = await open(page);
  await page.getByRole('button', { name: /^Run it live/ }).click();
  await expect(page.locator('[data-live-status]')).toHaveAttribute('data-result', 'match', { timeout: 60_000 });
  for (const [id, title] of [['twice', 'Applied twice'], ['format', 'Formatter rewrites'], ['shift', 'Lines shift']]) {
    await page.getByRole('radio', { name: title }).check();
    await expect.poll(() => page.evaluate((id) => id in window.alignDemo.live, id)).toBe(true);
  }
  for (const id of ids) {
    expect(await page.evaluate((id) => window.alignDemo.live[id], id), id).toBe(await recorded(id));
  }
  await expect(page.locator('[data-source]')).toContainText('engine in your browser');
  expect(seen.blocked).toEqual([]);
  expect(seen.errors).toEqual([]);
  const origin = new URL(baseURL).origin;
  expect(seen.urls.filter((url) => !url.startsWith(`${origin}/`) && !url.startsWith('blob:'))).toEqual([]);
});

test('the policy names no other site', async ({ page }) => {
  await open(page);
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("script-src 'self' 'wasm-unsafe-eval';");
  expect(policy).not.toMatch(/https?:|\*|'unsafe-inline'|'unsafe-eval'/);
  expect(await page.locator('[style]').count()).toBe(0);
});

test('it works from the keyboard', async ({ page }) => {
  await open(page);
  await align(page).focus();
  await page.keyboard.press('Space');
  await expect(align(page)).toHaveAttribute('aria-checked', 'true');
  await next(page).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-position]')).toHaveText('Step 2 of 5');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-position]')).toHaveText('Step 3 of 5');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-position]')).toHaveText('Step 2 of 5');
  // The last step is reached and left without the focus falling off the button.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Enter');
  await expect(next(page)).toBeFocused();
  await page.getByRole('radio', { name: 'Lines shift' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Applied twice' })).toBeChecked();
  await expect(page.locator('[data-position]')).toHaveText('Start, 5 steps');
});

test.describe('by touch at 390px', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the two sides are tabs, and nothing scrolls sideways', async ({ page }) => {
    await open(page);
    const terminal = page.locator('[data-terminal]');
    const file = page.locator('[data-file]');
    await expect(terminal).toBeVisible();
    await expect(file).toBeHidden();
    await align(page).tap();
    for (let i = 0; i < 3; i++) await next(page).tap();
    await expect(page.locator('.align.refusal')).toBeVisible();
    await page.getByRole('tab', { name: /Real file/ }).tap();
    await expect(file).toBeVisible();
    await expect(terminal).toBeHidden();
    await expect(next(page)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    for (const target of await page.locator('button, .scenarios label, summary, header a, footer a:not(p a)').all()) {
      if (!(await target.isVisible())) continue;
      const box = await target.boundingBox();
      expect(box.height, await target.textContent()).toBeGreaterThanOrEqual(43.5);
    }
  });
});

for (const width of [820, 1180, 1440]) {
  test(`at ${width}px both sides show and nothing scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await toEnd(page);
    await expect(page.locator('[data-file]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('nothing is animated', async ({ page }) => {
    await open(page);
    await next(page).click();
    await next(page).click();
    await expect(page.locator('[data-file] .changed')).toHaveCount(1);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('all three runs can be read', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('[data-demo]')).toBeHidden();
    const text = page.locator('[data-transcript]');
    await expect(text).toContainText('[STALE LINE NUMBERS]');
    await expect(text).toContainText('[TAIL DIFF:');
    for (const title of ['Lines shift', 'Applied twice', 'Formatter rewrites']) {
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
    }
    await expect(page.getByText('The agent is a script. The engine is real')).toBeVisible();
  });
});

test('keeps nothing but the shared theme, and installs no worker', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Change theme' }).click();
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await toEnd(page);
  const keys = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]);
  expect(keys.filter((key) => key !== 'va:theme' && !key.startsWith('align-agent:'))).toEqual([]);
  expect(await page.evaluate(async () => (await navigator.serviceWorker?.getRegistrations())?.length ?? 0)).toBe(0);
});

test('in a frame on the site only the demo shows, and it follows the site\'s theme', async ({ page }) => {
  await page.goto('licenses.txt'); // any page of the same origin can hold the frame
  await page.setContent('<iframe src="./?embed" width="700" height="900"></iframe>');
  const frame = page.frameLocator('iframe');
  await expect(frame.locator('[data-demo]')).toBeVisible();
  for (const part of ['.top', '.intro', '[data-transcript]', 'footer']) await expect(frame.locator(part)).toBeHidden();
  for (const theme of ['dark', 'neon', 'light']) {
    await page.evaluate((value) => localStorage.setItem('va:theme', value), theme);
    await expect(frame.locator('html')).toHaveAttribute('data-theme', theme);
  }
  await page.evaluate(() => localStorage.removeItem('va:theme'));
  await expect(frame.locator('html')).not.toHaveAttribute('data-theme');
});

test('a frame whose runs cannot be fetched still shows them as text', async ({ page }) => {
  await page.route('**/data/*.json', (route) => route.abort());
  await page.goto('./?embed');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('[data-transcript]')).toBeVisible();
});
