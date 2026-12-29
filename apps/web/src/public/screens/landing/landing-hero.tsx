import { BrandGlyph, Button } from '@oppenheimer/design-system-web';
import { Link } from '@tanstack/react-router';
import { REPOSITORY_URL } from '../../lib/repository';
import { useLandingCopy } from './hooks/use-landing-copy';
import { LandingConsole } from './landing-console';
import { LandingPhoto } from './landing-photo';

export function LandingHero() {
  const { t } = useLandingCopy();

  return (
    <section className="mx-auto max-w-6xl px-5 pt-16 pb-20 sm:px-8 lg:pt-24 lg:pb-28">
      <h1 className="text-h1 font-medium text-balance sm:text-display-sm">
        {t('hero.title')}
        <span className="block text-fg-muted">{t('hero.titleRest')}</span>
      </h1>
      <p className="mt-6 max-w-2xl text-lg text-fg-muted">{t('hero.body')}</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button size="lg" render={<Link to="/register" />}>
          {t('translation:public.navigation.createAccount')}
        </Button>
        <Button variant="outline" size="lg" render={<a href={REPOSITORY_URL} />}>
          <BrandGlyph name="github" aria-hidden="true" />
          {t('hero.source')}
        </Button>
      </div>
      <LandingPhoto file="calutron-operators" className="mt-14 px-4 pt-4 sm:px-14 sm:pt-14">
        <LandingConsole />
      </LandingPhoto>
    </section>
  );
}
