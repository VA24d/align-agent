// Captures a still of the real demo, at the step where ALIGN refuses the stale edit: web/poster.jpg.
import { spawn } from 'node:child_process';
import { statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const port = Number(process.env.PORT ?? 4740);
const LIMIT = 60_000;

const server = spawn(process.execPath, [here('serve.mjs')], { env: { ...process.env, PORT: String(port) } });
const browser = await chromium.launch();
try {
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve);
    server.once('exit', () => reject(new Error(`serve.mjs did not start on port ${port}`)));
  });
  const page = await browser.newPage({ viewport: { width: 960, height: 600 }, colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto(`http://127.0.0.1:${port}/align-agent/`);
  await page.getByRole('switch', { name: 'ALIGN' }).click();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.locator('.align.refusal').waitFor();
  // Boxes are measured from the top of the page, so go back there after the clicks.
  await page.evaluate(async () => {
    await document.fonts.ready;
    scrollTo(0, 0);
  });
  // From the task line down to the end of the terminal, so no line of text is cut.
  const top = await page.locator('.task').boundingBox();
  const bottom = await page.locator('[data-terminal]').boundingBox();
  const clip = { x: 0, y: top.y - 16, width: 960, height: bottom.y + bottom.height - top.y + 32 };
  let image;
  for (let quality = 85; quality >= 35; quality -= 10) {
    image = await page.screenshot({ type: 'jpeg', quality, clip, fullPage: true });
    if (image.length < LIMIT) break;
  }
  if (image.length >= LIMIT) throw new Error(`poster is ${image.length} bytes, over ${LIMIT}`);
  writeFileSync(here('poster.jpg'), image);
  console.log(`poster.jpg ${statSync(here('poster.jpg')).size} bytes`);
} finally {
  await browser.close();
  server.kill();
}
