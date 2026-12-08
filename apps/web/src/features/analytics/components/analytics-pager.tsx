import { RunsListFoot } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import type { AnalyticsPage } from '../lib/analytics-page';

/**
 * Where a long list's page sits ("11–20 of 64") and the buttons to the pages
 * either side. A list that fits on one page draws none.
 */
export function AnalyticsPager({
  page,
  onPage,
}: {
  page: AnalyticsPage<unknown>;
  onPage: (next: number) => void;
}) {
  const { t } = useTranslation();
  if (page.pages < 2) return null;
  return (
    <RunsListFoot
      range={t('analytics.pager.range', { from: page.first, to: page.last, total: page.total })}
      previousLabel={t('analytics.pager.previous')}
      nextLabel={t('analytics.pager.next')}
      onPrevious={page.page > 1 ? () => onPage(page.page - 1) : undefined}
      onNext={page.page < page.pages ? () => onPage(page.page + 1) : undefined}
    />
  );
}
