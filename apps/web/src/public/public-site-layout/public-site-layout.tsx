import type { ReactNode } from 'react';
import { SiteFooter } from '../site-footer/site-footer';
import { SiteHeader } from '../site-header/site-header';

/** The chrome of the public site's pages. `navigation` is the page's own links, in the header. */
export function PublicSiteLayout({
  navigation,
  languageSwitcher = true,
  children,
}: {
  navigation?: ReactNode;
  /** Off on a page that has one language. */
  languageSwitcher?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="min-h-svh bg-canvas text-fg">
      <SiteHeader>{navigation}</SiteHeader>
      <main>{children}</main>
      <SiteFooter languageSwitcher={languageSwitcher} />
    </div>
  );
}
