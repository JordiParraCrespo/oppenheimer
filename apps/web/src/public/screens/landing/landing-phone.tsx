import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingHeading } from './landing-heading';
import { LandingSection } from './landing-section';
import { LandingShot } from './landing-shot';

const SHOTS = ['phone-session', 'phone-inbox'] as const;

export function LandingPhone() {
  const { t } = useLandingCopy();

  return (
    <LandingSection className="grid items-center gap-12 lg:grid-cols-2">
      <LandingHeading title={t('phone.title')} body={t('phone.body')} />
      <div className="grid max-w-md grid-cols-2 gap-4 sm:gap-6 lg:justify-self-end">
        {SHOTS.map((shot) => (
          <div key={shot}>
            <LandingShot shot={shot} />
          </div>
        ))}
      </div>
    </LandingSection>
  );
}
