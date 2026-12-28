import { SiteFooter } from '../../site-footer/site-footer';
import { SiteHeader } from '../../site-header/site-header';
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
    <div className="min-h-svh bg-canvas text-fg">
      <SiteHeader>
        <LandingNavigation />
      </SiteHeader>
      <main>
        <LandingHero />
        <LandingAgents />
        <LandingWorkflow />
        <LandingAnywhere />
        <LandingPrivacy />
        <LandingQuestions />
        <LandingClosing />
      </main>
      <SiteFooter />
    </div>
  );
}
