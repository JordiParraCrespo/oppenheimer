import {
  DateRangePicker,
  PageHeader,
  PageHeaderRow,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import { useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useAnalyticsRange } from '../hooks/use-analytics-view';
import { useShownAnalyticsTab } from '../hooks/use-shown-analytics-tab';
import {
  ANALYTICS_RANGES,
  type AnalyticsRange,
  GITHUB_RANGES,
  takesProject,
} from '../lib/analytics-search';
import { AnalyticsProjectPicker } from './analytics-project-picker';

/**
 * Analytics' title, the project on the tabs that take one, and the range
 * every tab shares (the tabs are the sidebar's rows): a named range, or any
 * days picked in the calendar, which then lights no named range. GitHub reads
 * hours back from now, not calendar days, so it offers only the ranges it
 * reads and lights 7 days for the others, as it reads them. It only needs the
 * address and the project list, which it reads on its own, so it is drawn
 * before a tab's read answers and stays put while it loads or when the
 * reader switches tab.
 */
export function AnalyticsHeader() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { today, range, days, setRange, setDays } = useAnalyticsRange();
  const tab = useShownAnalyticsTab();
  const github = tab === 'github';
  const ranges: readonly AnalyticsRange[] = github ? GITHUB_RANGES : ANALYTICS_RANGES;
  const shown = range && ranges.includes(range) ? range : github ? 'd7' : '';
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
              value={shown}
              onValueChange={(next) => setRange(next as AnalyticsRange)}
              aria-label={t('analytics.rangeLabel')}
            >
              {ranges.map((value) => (
                <SegmentedControlItem key={value} value={value}>
                  {t(`analytics.ranges.${value}`)}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            {github ? null : (
              <DateRangePicker
                value={days}
                onValueChange={setDays}
                today={today}
                locale={locale}
                labels={{
                  custom: range ? '' : t('analytics.picker.custom'),
                  done: t('analytics.picker.done'),
                  previous: t('analytics.picker.previousMonth'),
                  next: t('analytics.picker.nextMonth'),
                  choose: t('analytics.picker.choose'),
                  days: (count) => t('analytics.picker.days', { count }),
                }}
              />
            )}
          </div>
        }
      />
    </PageHeader>
  );
}
