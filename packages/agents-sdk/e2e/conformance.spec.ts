/**
 * The built ES modules, loaded by Chromium itself with no bundler, playing
 * the turns Node plays (`conformance/scenarios.mjs`).
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { sseOf } from '../conformance/scenarios.mjs';
import { PACKAGE, serve } from './serve.spec-support';

type Played = { name: string; actual: unknown; expected: unknown }[];

const { exports } = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
/** What a bundler for the browser resolves the root to. */
const ENTRY = exports['.'].import.default.replace('./', '/');

const fromPackage = (path: string) => join(PACKAGE, path === '/' ? 'e2e/blank.html' : path);

// Over plain http a page has no `crypto.subtle`, and a turn must run the same.
for (const origin of ['https://agents-sdk.test', 'http://agents-sdk.test']) {
  test(`plays every scenario on ${origin}`, async ({ page }) => {
    const outside = await serve(page, origin, fromPackage);
    await page.goto(origin);
    expect(await page.evaluate(() => crypto.subtle !== undefined)).toBe(origin.startsWith('https'));
    const played: Played = await page.evaluate(async (entry) => {
      const [sdk, { playAll }] = await Promise.all([
        import(entry),
        import('/conformance/scenarios.mjs' as string),
      ]);
      return playAll(sdk);
    }, ENTRY);
    expect(played.length).toBeGreaterThan(0);
    for (const { name, actual, expected } of played) expect(actual, name).toEqual(expected);
    expect(outside).toEqual([]);
  });
}

test('reads a stream over the browser’s own fetch, and Stop closes the connection', async ({
  page,
}) => {
  // Pieces of seven bytes, so characters and events arrive cut; then it stays open.
  const wire = sseOf(['Hel', 'lo é'])
    .slice(0, -3)
    .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join('');
  let onClose = () => {};
  const closed = new Promise<void>((resolve) => {
    onClose = resolve;
  });
  const gateway = createServer(async (_request, response) => {
    response.on('close', onClose);
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    const bytes = Buffer.from(wire);
    for (let at = 0; at < bytes.length; at += 7) {
      response.write(bytes.subarray(at, at + 7));
      await new Promise((resolve) => setImmediate(resolve));
    }
  });
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  try {
    const origin = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
    await serve(page, origin, fromPackage);
    await page.route(`${origin}/gateway/**`, (route) => route.continue());
    await page.goto(origin);
    const seen = await page.evaluate(async (entry) => {
      const sdk = await import(entry);
      const stop = new AbortController();
      const turn = { model: 'test-model', systemPrompt: '', history: [], message: 'Hi' };
      const account = { provider: 'glm', apiKey: '', baseUrl: `${location.origin}/gateway` };
      let text = '';
      let last: unknown;
      for await (const event of sdk.runBotTurn(turn, { account, tools: [] }, stop.signal)) {
        last = event;
        if (event.type === 'text.delta') text += event.text;
        if (text === 'Hello é') stop.abort();
      }
      return { text, last };
    }, ENTRY);
    expect(seen).toEqual({ text: 'Hello é', last: { type: 'done', reason: 'cancelled' } });
    await closed;
  } finally {
    gateway.closeAllConnections();
    gateway.close();
  }
});
