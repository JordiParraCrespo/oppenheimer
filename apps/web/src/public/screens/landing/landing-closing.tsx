import { Button } from '@oppenheimer/design-system-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

export function LandingClosing() {
  const { t } = useTranslation();

  return (
    <section className="mx-auto max-w-6xl px-5 pb-20 sm:px-8 lg:pb-28">
      <div className="relative isolate flex min-h-120 items-end overflow-hidden rounded-xl bg-canvas-recessed p-5 sm:p-10">
        <img
          src="/imagery/calutron-operators.webp"
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 -z-10 size-full object-cover"
        />
        <div className="w-full max-w-md rounded-lg bg-card p-7 shadow-modal">
          <h2 className="text-h2 font-medium">{t('public.landing.closing.title')}</h2>
          <p className="mt-3 text-body text-fg-muted">{t('public.landing.closing.body')}</p>
          <Button size="lg" className="mt-6" render={<Link to="/register" />}>
            {t('public.navigation.createAccount')}
          </Button>
        </div>
      </div>
    </section>
  );
}
