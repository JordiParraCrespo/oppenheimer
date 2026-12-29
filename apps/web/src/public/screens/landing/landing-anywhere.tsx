import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingBots } from './landing-bots';
import { LandingFeature } from './landing-feature';
import { LandingInbox } from './landing-inbox';
import { LandingPhone } from './landing-phone';
import { LandingScripts } from './landing-scripts';
import { LandingSection } from './landing-section';

export function LandingAnywhere() {
  const { t } = useLandingCopy();

  return (
    <LandingSection id="anywhere" title={t('anywhere.title')} titleRest={t('anywhere.titleRest')}>
      <div className="mt-14 grid gap-12 md:grid-cols-3 md:gap-6">
        <LandingFeature title={t('anywhere.approve.title')} body={t('anywhere.approve.body')}>
          <LandingPhone />
        </LandingFeature>
        <LandingFeature title={t('anywhere.inbox.title')} body={t('anywhere.inbox.body')}>
          <LandingInbox />
        </LandingFeature>
        <LandingFeature title={t('anywhere.bots.title')} body={t('anywhere.bots.body')}>
          <LandingBots />
        </LandingFeature>
      </div>
      <LandingScripts />
    </LandingSection>
  );
}
