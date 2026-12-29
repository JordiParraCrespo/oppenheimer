import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingAgents } from './landing-agents';
import { LandingFeature } from './landing-feature';
import { LandingPhone } from './landing-phone';
import { LandingRoutine } from './landing-routine';

/** What the product does, a screenshot of the console for each. */
export function LandingFeatures() {
  const { t } = useLandingCopy();

  return (
    <>
      <LandingFeature
        id="sessions"
        title={t('sessions.title')}
        body={t('sessions.body')}
        shot="sessions"
      />
      <LandingAgents />
      <LandingFeature id="plan" title={t('plan.title')} body={t('plan.body')} shot="plan" />
      <LandingFeature title={t('inbox.title')} body={t('inbox.body')} shot="inbox" />
      <LandingPhone />
      <LandingFeature id="bots" title={t('bots.title')} body={t('bots.body')} shot="bots" />
      <LandingRoutine />
    </>
  );
}
