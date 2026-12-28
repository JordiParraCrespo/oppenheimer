import { Link } from '@oppenheimer/design-system-web';
import { Link as RouterLink } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { REPOSITORY_URL } from '../../lib/repository';
import { LandingSection } from './landing-section';

const ITEMS = ['checkout', 'ports', 'logins', 'tokens'] as const;

export function LandingPrivacy() {
  const { t } = useTranslation();

  return (
    <LandingSection id="your-code" title={t('public.landing.privacy.title')}>
      <div className="mt-12 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
        {ITEMS.map((key) => (
          <div key={key} className="border-t border-border-strong pt-4">
            <h3 className="text-h4 font-medium">
              {t(`public.landing.privacy.items.${key}.title`)}
            </h3>
            <p className="mt-2 text-body text-fg-muted">
              {t(`public.landing.privacy.items.${key}.body`)}
            </p>
          </div>
        ))}
      </div>
      <div className="mt-10 flex flex-wrap gap-x-8 gap-y-3 text-body">
        <Link render={<RouterLink to="/privacy" />}>{t('public.landing.privacy.policy')}</Link>
        <Link href={REPOSITORY_URL}>{t('public.landing.privacy.source')}</Link>
      </div>
    </LandingSection>
  );
}
