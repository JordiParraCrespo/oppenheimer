/**
 * `examples/browser/`, bundled by Vite against the built package the way an
 * app would, then used in Chromium.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { build } from 'vite';
import { PACKAGE, serve } from './serve.spec-support';

const ORIGIN = 'https://example.test';

let out = '';

test.beforeAll(async ({ browserName: _ }, info) => {
  out = join(info.project.outputDir, `example-${info.workerIndex}`);
  await build({
    root: join(PACKAGE, 'examples/browser'),
    configFile: false,
    logLevel: 'error',
    build: { outDir: out, emptyOutDir: true, minify: false },
  });
});

const open = async (page: Page) => {
  const outside = await serve(page, ORIGIN, (path) =>
    join(out, path === '/' ? 'index.html' : path),
  );
  await page.goto(ORIGIN);
  return outside;
};

test('the bundle holds no key, no Node module and nothing left to resolve', () => {
  const assets = join(out, 'assets');
  const bundle = readdirSync(assets)
    .map((file) => readFileSync(join(assets, file), 'utf8'))
    .join('\n');
  expect(bundle).toContain('read_cart');
  expect(bundle).not.toMatch(/\bsk-[A-Za-z0-9_-]{8,}/);
  expect(bundle).not.toMatch(/node:|__vite-browser-external|process\.env|\brequire\(/);
});

test('answers from the page’s own tool, asking nothing of the network', async ({ page }) => {
  const outside = await open(page);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('output')).toHaveText('In your cart: two lemons, a loaf of bread.');
  await expect(page.locator('pre')).toContainText('{"type":"done","reason":"completed"}');
  expect(outside).toEqual([]);
});

test('runs on the gateway the host injects, and Stop ends the turn', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      modelGateway: async function* (_request: unknown, signal: AbortSignal) {
        yield { type: 'text.delta', text: 'From the host' };
        await new Promise((resolve) => signal.addEventListener('abort', resolve));
      },
    });
  });
  await open(page);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('output')).toHaveText('From the host');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('pre')).toHaveText('{"type":"done","reason":"cancelled"}\n');
});
