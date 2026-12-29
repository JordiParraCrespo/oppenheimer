import en from '@oppenheimer/translations/en/landing.json';
import es from '@oppenheimer/translations/es/landing.json';
import i18n from 'i18next';
import { useTranslation } from 'react-i18next';

/**
 * The landing page's words travel with its own chunk. In the console's
 * catalog, which the entry bundles, everybody signed in would download them.
 */
i18n.addResourceBundle('en', 'landing', en);
i18n.addResourceBundle('es', 'landing', es);

/** `t('hero.title')` is the landing's own copy; `t('translation:nav.…')` is the console's. */
export function useLandingCopy() {
  return useTranslation(['landing', 'translation']);
}
