import en from '@oppenheimer/translations/en/browser.json';
import landing from '@oppenheimer/translations/en/landing.json';
import { createInstance } from 'i18next';

/**
 * The landing page is written in English only. This instance words its header
 * and footer in English too, and has no language detector, so opening the page
 * never changes the language the reader picked for the console.
 */
export const landingI18n = createInstance();

void landingI18n.init({
  lng: 'en',
  initAsync: false,
  defaultNS: 'translation',
  resources: { en: { translation: en, landing } },
  interpolation: { escapeValue: false },
});
