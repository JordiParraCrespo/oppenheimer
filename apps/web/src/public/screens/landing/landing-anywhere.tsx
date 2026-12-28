import { useTranslation } from 'react-i18next';
import { LandingBots } from './landing-bots';
import { LandingFeature } from './landing-feature';
import { LandingInbox } from './landing-inbox';
import { LandingPhone } from './landing-phone';
import { LandingScripts } from './landing-scripts';
import { LandingSection } from './landing-section';

export function LandingAnywhere() {
  const { t } = useTranslation();

  return (
    <LandingSection
      id="anywhere"
      title={t('public.landing.anywhere.title')}
      titleRest={t('public.landing.anywhere.titleRest')}
    >
      <div className="mt-14 grid gap-12 md:grid-cols-3 md:gap-6">
        <LandingFeature
          title={t('public.landing.anywhere.approve.title')}
          body={t('public.landing.anywhere.approve.body')}
        >
          <LandingPhone />
        </LandingFeature>
        <LandingFeature
          title={t('public.landing.anywhere.inbox.title')}
          body={t('public.landing.anywhere.inbox.body')}
        >
          <LandingInbox />
        </LandingFeature>
        <LandingFeature
          title={t('public.landing.anywhere.bots.title')}
          body={t('public.landing.anywhere.bots.body')}
        >
          <LandingBots />
        </LandingFeature>
      </div>
      <LandingScripts />
    </LandingSection>
  );
}
