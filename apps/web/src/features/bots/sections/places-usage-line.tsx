import { usePlacesUsage } from '@oppenheimer/frontend-consumer/react';
import { dateFormatter, useLocale } from '@oppenheimer/frontend-web';
import type { PlacesSku } from '@oppenheimer/shared/schemas/places-usage';
import { useTranslation } from 'react-i18next';

/**
 * Under a connected Google Places key: this month's searches and lookups with
 * hours beside the free calls bots stop at, and when they come back. Bots
 * never go past them, so the workspace's Google Cloud project is never billed.
 * It draws nothing while it loads or when the read fails: the row above
 * already says the key is connected, and the line is extra.
 */
export function PlacesUsageLine() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { data } = usePlacesUsage();
  if (!data) return null;
  const count = (sku: PlacesSku) => data.skus.find((row) => row.sku === sku);
  const searches = count('text_search_pro');
  const hours = count('place_details_enterprise');
  if (!searches || !hours) return null;
  const number = (value: number) => value.toLocaleString(locale);
  return (
    <span className="mt-1 block text-fg-subtle" data-testid="places-usage">
      {t('settings.modelProviders.placesUsage', {
        searches: number(searches.used),
        searchesFree: number(searches.free),
        hours: number(hours.used),
        hoursFree: number(hours.free),
        resetsOn: dateFormatter(locale, { dateStyle: 'medium' }).format(new Date(data.resetsAt)),
      })}
    </span>
  );
}
