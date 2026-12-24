import { DateRangePicker, PageHeader, PageHeaderRow } from '@oppenheimer/design-system-web';
import { useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useAnalyticsRange } from '../../hooks/use-analytics-view';
import {
  ANALYTICS_RANGES,
  type AnalyticsRange,
  daysOf,
  GITHUB_RANGES,
  takesProject,
} from '../../lib/analytics-search';
import { AnalyticsProjectPicker } from './analytics-project-picker';
import { useShownAnalyticsTab } from './hooks/use-shown-analytics-tab';

/**
 * Analytics' title, the project on the tabs that take one, and the period
 * every tab shares (the tabs are the sidebar's rows), in one compact picker:
 * the named ranges are its presets, and any days can be picked in its
 * calendar. A pick that is a named range's days keeps the range's name in the
 * address, so it moves on at midnight. GitHub reads hours back from now, not
 * calendar days, so it offers only the ranges it reads, no calendar, and
 * shows 7 days for the others, as it reads them. It only needs the address
 * and the project list, which it reads on its own, so it is drawn before a
 * tab's read answers and stays put while it loads or when the reader
 * switches tab.
 */
export function AnalyticsHeader() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { today, range, days, setRange, setDays } = useAnalyticsRange();
  const tab = useShownAnalyticsTab();
  const github = tab === 'github';
  const ranges: readonly AnalyticsRange[] = github ? GITHUB_RANGES : ANALYTICS_RANGES;
  const presets = ranges.map((id) => ({
    id,
    label: t(`analytics.ranges.${id}`),
    range: daysOf(id, today),
  }));
  const value = github && !(range && ranges.includes(range)) ? daysOf('d7', today) : days;
  return (
    <PageHeader>
      <PageHeaderRow
        size="display"
        title={t('analytics.title')}
        actions={
          // Wraps under itself on a narrow page rather than pushing past it.
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
            {tab && takesProject(tab) ? <AnalyticsProjectPicker /> : null}
            <DateRangePicker
              compact
              calendar={!github}
              value={value}
              onValueChange={(next) => {
                const named = presets.find(
                  (p) => p.range.from === next.from && p.range.to === next.to,
                );
                if (named) setRange(named.id);
                else setDays(next);
              }}
              presets={presets}
              today={today}
              locale={locale}
              labels={{
                done: t('analytics.picker.done'),
                previous: t('analytics.picker.previousMonth'),
                next: t('analytics.picker.nextMonth'),
                choose: t('analytics.rangeLabel'),
                days: (count) => t('analytics.picker.days', { count }),
              }}
            />
          </div>
        }
      />
    </PageHeader>
  );
}
