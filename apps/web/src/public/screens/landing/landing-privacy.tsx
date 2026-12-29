import { Link } from '@oppenheimer/design-system-web';
import { Link as RouterLink } from '@tanstack/react-router';
import { REPOSITORY_URL } from '../../lib/repository';
import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingSection } from './landing-section';

const ITEMS = ['checkout', 'ports', 'logins', 'tokens'] as const;

export function LandingPrivacy() {
  const { t } = useLandingCopy();

  return (
    <LandingSection id="your-code" title={t('privacy.title')}>
      <div className="mt-12 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
        {ITEMS.map((key) => (
          <div key={key} className="border-t border-border-strong pt-4">
            <h3 className="text-h4 font-medium">{t(`privacy.items.${key}.title`)}</h3>
            <p className="mt-2 text-body text-fg-muted">{t(`privacy.items.${key}.body`)}</p>
          </div>
        ))}
      </div>
      <div className="mt-10 flex flex-wrap gap-x-8 gap-y-3 text-body">
        <Link render={<RouterLink to="/privacy" />}>{t('privacy.policy')}</Link>
        <Link href={REPOSITORY_URL}>{t('privacy.source')}</Link>
      </div>
    </LandingSection>
  );
}
