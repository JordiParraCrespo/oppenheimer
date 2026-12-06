import {
  PageHeader,
  PageHeaderRow,
  PillTabLink,
  PillTabNav,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useAnalyticsRange } from '../hooks/use-analytics-view';
import { ANALYTICS_RANGES, ANALYTICS_TABS, type AnalyticsRange } from '../lib/analytics-search';

/**
 * Analytics' title, the range every tab shares and the tabs, each a page.
 * They only need the address, so they are drawn before a tab's read answers
 * and stay put while it loads or when the reader switches tab; a tab link
 * keeps the range.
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
      <PillTabNav label={t('analytics.tabs.label')}>
        {ANALYTICS_TABS.map((tab) => (
          <PillTabLink
            key={tab}
            render={
              // The router's link lights the tab and sets `aria-current`, so
              // one reading of the location decides it: a second one lagged
              // while the next tab loaded, and both tabs read as current.
              <Link
                to={`/analytics/${tab}`}
                activeProps={{ 'data-active': '' }}
                search={(previous: Record<string, unknown>) => ({ range: previous.range })}
              />
            }
          >
            {t(`analytics.tabs.${tab}`)}
          </PillTabLink>
        ))}
      </PillTabNav>
    </PageHeader>
  );
}
