import { BrandMark, Button, Wordmark } from '@oppenheimer/design-system-web';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** The public site's header. `children` is the page's own navigation, between the name and the ways in. */
export function SiteHeader({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();

  return (
    <header className="sticky top-0 z-20 border-b border-border-subtle bg-canvas">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-5 sm:px-8">
        <Link
          to="/"
          aria-label={t('public.navigation.home')}
          className="flex items-center gap-2 rounded-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-4"
        >
          <BrandMark size={24} aria-hidden="true" />
          <Wordmark />
        </Link>
        {children}
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" render={<Link to="/login" />}>
            {t('public.navigation.signIn')}
          </Button>
          <Button
            variant="secondary"
            className="hidden sm:inline-flex"
            render={<Link to="/register" />}
          >
            {t('public.navigation.createAccount')}
          </Button>
        </div>
      </div>
    </header>
  );
}
