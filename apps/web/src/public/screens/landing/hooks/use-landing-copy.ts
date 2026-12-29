import { useTranslation } from 'react-i18next';

/** The page's own copy first, then the console's (`translation:`), from `landingI18n`. */
export function useLandingCopy() {
  return useTranslation(['landing', 'translation']);
}
