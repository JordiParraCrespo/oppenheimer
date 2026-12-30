import { defineConfig } from '@playwright/test';
import { chromiumPath } from '../../scripts/lib/chromium.mjs';

/**
 * The built package in Chromium (`pnpm build` first). The specs answer every
 * page and file from this folder, so nothing is fetched from outside.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  workers: 1,
  reporter: [['list']],
  use: { launchOptions: { executablePath: chromiumPath() } },
});
