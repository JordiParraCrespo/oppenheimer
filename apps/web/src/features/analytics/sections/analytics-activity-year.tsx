import { ActivityGrid, Panel, WeekBars } from '@oppenheimer/design-system-web';
import { useSuspenseAnalytics } from '@oppenheimer/frontend-consumer/react';
import {
  ErrorAlert,
  formatCalendarDay,
  formatMonthName,
  formatTokens,
  formatWorkTime,
} from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsFigure } from '../components/analytics-figure';
import { useActivityQuery } from '../hooks/use-activity-query';
import { activityWeeks, isActive, monthColumns, streaksOf } from '../lib/analytics-year';

/**
 * The year the Activity panel draws, once it has answered: the streaks and
 * active days, the dot grid and the week bars. A refetch that fails keeps
 * them and says so above.
 */
export function AnalyticsActivityYear({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const { data, error } = useSuspenseAnalytics(useActivityQuery());
  const days = data.days.map((date, i) => ({
    date,
    tokens: data.tokensByDay[i] ?? 0,
    attendedSeconds: data.attendedByDay[i] ?? 0,
  }));
  const weeks = activityWeeks(days);
  const { longest, current } = streaksOf(days);
  const activeDays = days.filter(isActive).length;
  const weekly = weeks.map((week) => ({
    key: week[0]?.date ?? '',
    value: week.reduce((sum, day) => sum + (day?.tokens ?? 0), 0),
    active: week.some((day) => day !== null && isActive(day)),
  }));

  return (
    <Panel
      title={t('analytics.activity.title')}
      meta={
        <span className="figures">
          {t('analytics.activity.meta', { tokens: formatTokens(data.totals.tokens, locale) })}
        </span>
      }
    >
      <ErrorAlert error={error} fallback={t('analytics.activity.loadFailed')} />
      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(100%,140px),1fr))] gap-6">
        <AnalyticsFigure
          size="lg"
          label={t('analytics.activity.longest')}
          value={t('analytics.activity.days', { count: longest })}
        />
        <AnalyticsFigure
          size="lg"
          label={t('analytics.activity.current')}
          value={t('analytics.activity.days', { count: current })}
        />
        <AnalyticsFigure size="lg" label={t('analytics.activity.activeDays')} value={activeDays} />
      </dl>
      <ActivityGrid
        weeks={weeks.map((week) =>
          week.map((day) =>
            day
              ? {
                  date: day.date,
                  value: day.tokens,
                  label: t('analytics.activity.dayLabel', {
                    date: formatCalendarDay(day.date, locale),
                    tokens: formatTokens(day.tokens, locale),
                    time: formatWorkTime(day.attendedSeconds, locale),
                  }),
                }
              : null,
          ),
        )}
        months={monthColumns(weeks).map(({ column, date }) => ({
          column,
          label: formatMonthName(date, locale),
        }))}
        less={t('analytics.activity.less')}
        more={t('analytics.activity.more')}
        aria-label={t('analytics.activity.gridLabel')}
      />
      <div className="flex flex-col gap-3">
        <span className="text-sm text-fg">
          {t('analytics.activity.weeks', {
            count: weekly.filter((week) => week.active).length,
          })}
        </span>
        <WeekBars
          weeks={weekly.map((week) => ({
            key: week.key,
            value: week.value,
            label: t('analytics.activity.weekLabel', {
              date: formatCalendarDay(week.key, locale),
              tokens: formatTokens(week.value, locale),
            }),
          }))}
          aria-label={t('analytics.activity.weeksLabel')}
        />
      </div>
    </Panel>
  );
}
