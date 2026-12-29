import { Button } from '@oppenheimer/design-system-web';
import { Link } from '@tanstack/react-router';
import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingHeading } from './landing-heading';
import { LandingPhoto } from './landing-photo';
import { LandingSection } from './landing-section';

export function LandingClosing() {
  const { t } = useLandingCopy();

  return (
    <LandingSection className="grid items-center gap-12 min-[900px]:grid-cols-2">
      <div>
        <LandingHeading title={t('closing.title')} body={t('closing.body')} />
        <Button size="lg" className="mt-8" render={<Link to="/register" />}>
          {t('translation:public.navigation.createAccount')}
        </Button>
      </div>
      <LandingPhoto photo="einstein" />
    </LandingSection>
  );
}
