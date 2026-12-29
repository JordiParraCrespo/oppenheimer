import { I18nextProvider } from 'react-i18next';
import { PublicSiteLayout } from '../../public-site-layout/public-site-layout';
import { LandingClosing } from './landing-closing';
import { LandingFeatures } from './landing-features';
import { LandingHero } from './landing-hero';
import { LandingNavigation } from './landing-navigation';
import { LandingPrivacy } from './landing-privacy';
import { LandingQuestions } from './landing-questions';
import { LandingScripts } from './landing-scripts';
import { landingI18n } from './lib/landing-i18n';

/** What Oppenheimer is, for someone who has no account yet. In English for every reader. */
export function LandingScreen() {
  return (
    <I18nextProvider i18n={landingI18n}>
      <div lang="en">
        <PublicSiteLayout navigation={<LandingNavigation />} languageSwitcher={false}>
          <LandingHero />
          <LandingFeatures />
          <LandingScripts />
          <LandingPrivacy />
          <LandingQuestions />
          <LandingClosing />
        </PublicSiteLayout>
      </div>
    </I18nextProvider>
  );
}
