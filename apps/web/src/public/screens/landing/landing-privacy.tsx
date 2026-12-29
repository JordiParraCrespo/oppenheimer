import { Link } from '@oppenheimer/design-system-web';
import { Link as RouterLink } from '@tanstack/react-router';
import { REPOSITORY_URL } from '../../lib/repository';
import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingHeading } from './landing-heading';
import { LandingSection } from './landing-section';

const ITEMS = ['checkout', 'ports', 'logins', 'tokens'] as const;

export function LandingPrivacy() {
  const { t } = useLandingCopy();

  return (
    <LandingSection id="your-code">
      <LandingHeading title={t('privacy.title')} />
      <div className="mt-10 grid gap-x-12 gap-y-10 sm:grid-cols-2">
        {ITEMS.map((key) => (
          <div key={key} className="border-t border-border-subtle pt-5">
            <h3 className="text-h4 font-semibold">{t(`privacy.items.${key}.title`)}</h3>
            <p className="mt-2 max-w-md text-body text-pretty text-fg-muted">
              {t(`privacy.items.${key}.body`)}
            </p>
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
