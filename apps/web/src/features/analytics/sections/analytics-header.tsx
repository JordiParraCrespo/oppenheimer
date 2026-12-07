import {
  PageHeader,
  PageHeaderRow,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { useAnalyticsRange } from '../hooks/use-analytics-view';
import { useShownAnalyticsTab } from '../hooks/use-shown-analytics-tab';
import { ANALYTICS_RANGES, type AnalyticsRange, takesProject } from '../lib/analytics-search';
import { AnalyticsProjectPicker } from './analytics-project-picker';

/**
 * Analytics' title, the project on the tabs that take one, and the range
 * every tab shares (the tabs are the sidebar's rows). It only needs the
 * address and the project list, which it reads on its own, so it is drawn
 * before a tab's read answers and stays put while it loads or when the
 * reader switches tab.
 */
export function AnalyticsHeader() {
  const { t } = useTranslation();
  const { range, setRange } = useAnalyticsRange();
  const tab = useShownAnalyticsTab();
  return (
    <PageHeader>
      <PageHeaderRow
        size="display"
        title={t('analytics.title')}
        actions={
          // Wraps under itself on a narrow page rather than pushing past it.
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            {tab && takesProject(tab) ? <AnalyticsProjectPicker /> : null}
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
          </div>
        }
      />
    </PageHeader>
  );
}
