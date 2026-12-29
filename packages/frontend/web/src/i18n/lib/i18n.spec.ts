// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  // What `apps/web/index.html` ships, and what the detector reads last.
  document.documentElement.lang = 'en';
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function languageFor(browser: string[]): Promise<string | undefined> {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(browser);
  const { default: i18n, i18nReady } = await import('./i18n');
  await i18nReady;
  return i18n.resolvedLanguage;
}

/**
 * A browser names a region (`es-ES`), the catalogs do not. What breaks this:
 * handing i18next the tag as it is. It takes any exact match in the list
 * before it tries a tag's language, so a later `en` beat the reader's Spanish.
 */
it.each([
  { browser: ['es-ES'], locale: 'es' },
  { browser: ['es-MX', 'en-US', 'en'], locale: 'es' },
  { browser: ['en-GB', 'es'], locale: 'en' },
  { browser: ['fr-FR', 'es-ES'], locale: 'es' },
  { browser: ['fr-FR'], locale: 'en' },
])('reads $browser as $locale', async ({ browser, locale }) => {
  expect(await languageFor(browser)).toBe(locale);
});

it('keeps the language picked on this device over the browser’s', async () => {
  localStorage.setItem('oppenheimer-locale', 'en');
  expect(await languageFor(['es-ES'])).toBe('en');
});

it('opens in the default language when what this device stored is not a language', async () => {
  localStorage.setItem('oppenheimer-locale', '--');
  expect(await languageFor(['fr-FR'])).toBe('en');
});
