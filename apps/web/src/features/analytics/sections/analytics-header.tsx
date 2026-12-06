import {
  PageHeader,
  PageHeaderRow,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { useAnalyticsRange } from '../hooks/use-analytics-view';
import { ANALYTICS_RANGES, type AnalyticsRange } from '../lib/analytics-search';

/**
 * Analytics' title and the range every tab shares (the tabs are the
 * sidebar's rows). It only needs the address, so it is drawn before a tab's
 * read answers and stays put while it loads or when the reader switches tab.
 */
export function AnalyticsHeader() {
  const { t } = useTranslation();
  const { range, setRange } = useAnalyticsRange();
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
    </PageHeader>
  );
}
