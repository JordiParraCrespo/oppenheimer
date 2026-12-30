import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const appDir = fileURLToPath(new URL('../../../../apps/desktop/', import.meta.url));
const fromDesktop = createRequire(
  new URL('../../../../apps/desktop/package.json', import.meta.url),
);
export const executablePath = fromDesktop('electron');
export const electron = fromDesktop('playwright-core')._electron;
