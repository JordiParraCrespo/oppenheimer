import { PublicSiteLayout } from '../../public-site-layout/public-site-layout';
import { LandingAgents } from './landing-agents';
import { LandingAnywhere } from './landing-anywhere';
import { LandingClosing } from './landing-closing';
import { LandingHero } from './landing-hero';
import { LandingNavigation } from './landing-navigation';
import { LandingPrivacy } from './landing-privacy';
import { LandingQuestions } from './landing-questions';
import { LandingWorkflow } from './landing-workflow';

/** What Oppenheimer is, for someone who has no account yet. */
export function LandingScreen() {
  return (
    <PublicSiteLayout navigation={<LandingNavigation />}>
      <LandingHero />
      <LandingAgents />
      <LandingWorkflow />
      <LandingAnywhere />
      <LandingPrivacy />
      <LandingQuestions />
      <LandingClosing />
    </PublicSiteLayout>
  );
}
