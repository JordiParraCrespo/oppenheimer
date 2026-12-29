import { BrandMark, Link } from '@oppenheimer/design-system-web';
import { LanguageSwitcher, ThemeToggle } from '@oppenheimer/frontend-web';
import { Link as RouterLink } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { REPOSITORY_URL, ROADMAP_URL, USER_GUIDE_URL } from '../lib/repository';
import { FooterGroup } from './footer-group';

/** The public site's footer: every page it has, the repository, and the reader's language and theme. */
export function SiteFooter({ languageSwitcher }: { languageSwitcher: boolean }) {
  const { t } = useTranslation();

  return (
    <footer className="border-t border-border-subtle">
      <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
        <div className="grid grid-cols-2 gap-10 md:grid-cols-4">
          <BrandMark size={32} aria-hidden="true" className="col-span-2 md:col-span-1" />
          <FooterGroup title={t('public.navigation.product')}>
            <Link muted render={<RouterLink to="/register" />}>
              {t('public.navigation.createAccount')}
            </Link>
            <Link muted render={<RouterLink to="/login" />}>
              {t('public.navigation.signIn')}
            </Link>
          </FooterGroup>
          <FooterGroup title={t('public.navigation.learn')}>
            <Link muted href={USER_GUIDE_URL}>
              {t('public.navigation.guide')}
            </Link>
            <Link muted href={ROADMAP_URL}>
              {t('public.navigation.roadmap')}
            </Link>
            <Link muted href={REPOSITORY_URL}>
              {t('public.navigation.source')}
            </Link>
          </FooterGroup>
          <FooterGroup title={t('public.footer.legalNavigation')}>
            <Link muted render={<RouterLink to="/privacy" />}>
              {t('public.navigation.privacy')}
            </Link>
            <Link muted render={<RouterLink to="/terms" />}>
              {t('public.navigation.terms')}
            </Link>
          </FooterGroup>
        </div>
        <div className="mt-14 flex flex-wrap items-center justify-between gap-4 text-sm text-fg-muted">
          <p>{t('public.footer.operator')}</p>
          <div className="flex items-center gap-2">
            {languageSwitcher ? <LanguageSwitcher /> : null}
            <ThemeToggle />
          </div>
        </div>
      </div>
    </footer>
  );
}
