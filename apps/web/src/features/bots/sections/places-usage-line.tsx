import { Button } from '@oppenheimer/design-system-web';
import { usePlacesUsage } from '@oppenheimer/frontend-consumer/react';
import { dateFormatter, ErrorAlert, useLocale } from '@oppenheimer/frontend-web';
import type { PlacesSku } from '@oppenheimer/shared/schemas/places-usage';
import { useTranslation } from 'react-i18next';
import { countFormatter } from '../lib/count-formatter';

/**
 * Under a connected Google Places key: this month's searches and lookups with
 * hours beside the free calls bots stop at, and when they come back.
 * It draws nothing while it loads. A failed read stays on screen with a retry,
 * so an unavailable report never reads as no usage.
 */
export function PlacesUsageLine() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { data, error, isFetching, refetch } = usePlacesUsage();
  if (!data) {
    if (!error) return null;
    return (
      <ErrorAlert
        className="mt-2"
        error={error}
        fallback={t('settings.modelProviders.placesUsageFailed')}
        action={
          <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const count = (sku: PlacesSku) => data.skus.find((row) => row.sku === sku);
  const searches = count('text_search_pro');
  const hours = count('place_details_enterprise');
  if (!searches || !hours) return null;
  const number = (value: number) => countFormatter(locale).format(value);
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
