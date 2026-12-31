import type { Organization, Thing, WebSite } from 'schema-dts';
import { repository, site } from '@/config/site';

/** Who publishes the site and what it is, for search engines. `origin` is the site's own address. */
export function siteSchemas(origin: URL): Thing[] {
  const organizationId = new URL('/#organization', origin).href;
  const organization: Organization = {
    '@type': 'Organization',
    '@id': organizationId,
    name: site.name,
    url: origin.href,
    logo: new URL('/favicon.svg', origin).href,
    sameAs: [repository.source],
  };
  const website: WebSite = {
    '@type': 'WebSite',
    '@id': new URL('/#website', origin).href,
    name: site.name,
    description: site.description,
    url: origin.href,
    inLanguage: 'en',
    publisher: { '@id': organizationId },
  };
  return [organization, website];
}
