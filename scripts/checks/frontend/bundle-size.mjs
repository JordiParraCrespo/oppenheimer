#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/**
 * Fails the build when an SPA's first load grows past its budget.
 *
 * What it measures is what a first-time visitor actually downloads before
 * anything renders: every script and stylesheet referenced from the built
 * `index.html`, gzipped at level 9 — the same level the Docker image
 * precompresses with, so the number matches what nginx serves. Route chunks are
 * deliberately excluded; they are fetched on navigation and are the thing
 * splitting is *for*.
 *
 * The budgets are not aspirations, they are the measured size plus a
 * little headroom. Raising one is a decision, and a reviewable diff — which is
 * the point. Vite's own 500KB chunk warning is not: it prints on every build and
 * nothing fails, which is how ~1.1MB in one chunk went unnoticed.
 */
import { gzipSync } from 'node:zlib';
import { Check } from '../../lib/check.mjs';

/**
 * The apps whose first load has a budget, in KB of gzipped bytes. The number lives
 * in the app (`bundle-budget.json`), so raising it is a change to that app and
 * selects its checks alone; what goes in a vendor group is the rule in
 * `@oppenheimer/tsconfig/vite-chunks.mjs`. Each change and its reason is in
 * git history.
 */
const APPS = [{ name: '@oppenheimer/web', dir: 'apps/web' }];
const BYTES_IN_KB = 1024;

/** Script and stylesheet URLs the entry HTML pulls in, as site-root paths. */
function initialAssets(html) {
  const urls = new Set();
  for (const match of html.matchAll(/(?:src|href)="\/([^"]+)"/g)) {
    const url = match[1];
    if (url.endsWith('.js') || url.endsWith('.css')) urls.add(url);
  }
  return [...urls].sort();
}

const inKB = (size) => `${size.toFixed(1).padStart(7)}KB`;

export class FirstLoad extends Check {
  name = 'First load';
  advice =
    'Either find the regression (`npx vite build` prints per-chunk sizes) or raise the budget in' +
    " the app's bundle-budget.json on purpose.";

  problems() {
    return APPS.flatMap((app) => this.#problemsOf(app));
  }

  summary() {
    return 'every budget met';
  }

  #problemsOf({ name, dir }) {
    const dist = `${dir}/dist`;
    if (!this.checkout.has(`${dist}/index.html`))
      return [`${name}: no build found at ${dist} — run \`pnpm build\` first.`];
    const assets = initialAssets(this.checkout.text(`${dist}/index.html`));
    const [there, missing] = [true, false].map((isThere) =>
      assets.filter((asset) => this.checkout.has(join(dist, asset)) === isThere),
    );
    const budget = this.checkout.json(`${dir}/bundle-budget.json`).firstLoadKB;
    const total = this.#printed(
      name,
      budget,
      there.map((asset) => [asset, this.#gzippedKB(join(dist, asset))]),
    );
    return [
      ...missing.map((asset) => `${name}: index.html names ${asset}, which is not in dist.`),
      ...(total > budget
        ? [
            `${name}: ${total.toFixed(2)}KB, ${(total - budget).toFixed(2)}KB over its budget of ${budget}KB.`,
          ]
        : []),
    ];
  }

  #gzippedKB(file) {
    return gzipSync(readFileSync(this.checkout.path(file)), { level: 9 }).length / BYTES_IN_KB;
  }

  /** Prints what each asset weighs, the heaviest first, and answers with the sum. */
  #printed(name, budget, sizes) {
    const total = sizes.reduce((sum, [, size]) => sum + size, 0);
    console.log(`\n${name} — first load, gzipped`);
    for (const [asset, size] of sizes.sort((a, b) => b[1] - a[1]))
      console.log(`  ${inKB(size)}  ${asset}`);
    console.log(`  ${'─'.repeat(9)}\n  ${inKB(total)}  total (budget ${budget}KB)\n`);
    return total;
  }
}

await FirstLoad.runIfMain(import.meta.url);
