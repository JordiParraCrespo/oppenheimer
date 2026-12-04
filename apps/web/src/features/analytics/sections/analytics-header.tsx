import {
  PageHeader,
  PageHeaderMeta,
  PageHeaderRow,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAnalyticsView } from '../hooks/use-analytics-view';
import { ANALYTICS_RANGES, type AnalyticsRange } from '../lib/analytics-search';

/**
 * Analytics' title and its range, which only need the URL, so they are drawn
 * before the range answers and stay put while it loads; `meta` is the line
 * under them, the range's dates once there are some.
 */
export function AnalyticsHeader({ meta }: { meta: ReactNode }) {
  const { t } = useTranslation();
  const { range, setRange } = useAnalyticsView();
  return (
    <PageHeader>
      <PageHeaderRow
        size="display"
        title={t('analytics.title')}
        actions={
          <SegmentedControl
            size="md"
            value={range}
            onValueChange={(next) => setRange(next as AnalyticsRange)}
            aria-label={t('analytics.rangeLabel')}
          >
            {ANALYTICS_RANGES.map((value) => (
              <SegmentedControlItem key={value} value={value}>
                {t(`analytics.ranges.${value}`)}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        }
      />
      <PageHeaderMeta indent={false}>{meta}</PageHeaderMeta>
    </PageHeader>
  );
}
