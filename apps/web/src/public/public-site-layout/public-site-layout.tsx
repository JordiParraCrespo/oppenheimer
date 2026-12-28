import type { ReactNode } from 'react';
import { SiteFooter } from '../site-footer/site-footer';
import { SiteHeader } from '../site-header/site-header';

/** The chrome of the public site's reading pages. The landing page composes its own, with its sections in the header. */
export function PublicSiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-svh bg-canvas text-fg">
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}
