import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Page } from '@playwright/test';

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
};

/** Answers `origin` from `files` (a URL's path → a folder) and refuses every other request, listing it. */
export async function serve(page: Page, origin: string, files: (path: string) => string) {
  const outside: string[] = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const file = files(url.pathname);
    if (url.origin !== origin || !existsSync(file)) {
      if (url.pathname !== '/favicon.ico') outside.push(url.href);
      return route.abort();
    }
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] ?? '' });
  });
  return outside;
}

export const PACKAGE = join(__dirname, '..');
