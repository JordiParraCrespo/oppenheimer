import { BrandGlyph, Button } from '@oppenheimer/design-system-web';
import { Link } from '@tanstack/react-router';
import { REPOSITORY_URL } from '../../lib/repository';
import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingPhoto } from './landing-photo';
import { LandingSection } from './landing-section';

export function LandingHero() {
  const { t } = useLandingCopy();

  return (
    <LandingSection className="grid items-center gap-12 min-[900px]:grid-cols-2">
      <div>
        <h1 className="font-display text-h1 font-semibold text-pretty sm:text-display-sm">
          {t('hero.title')}
        </h1>
        <p className="mt-5 max-w-md text-lg text-pretty text-fg-muted">{t('hero.body')}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button size="lg" render={<Link to="/register" />}>
            {t('translation:public.navigation.createAccount')}
          </Button>
          <Button variant="outline" size="lg" render={<a href={REPOSITORY_URL} />}>
            <BrandGlyph name="github" aria-hidden="true" />
            {t('hero.source')}
          </Button>
        </div>
      </div>
      <LandingPhoto photo="portrait" eager />
    </LandingSection>
  );
}
