import { ActivityGrid, Panel, Skeleton, WeekBars } from '@oppenheimer/design-system-web';
import { useSuspenseAnalytics } from '@oppenheimer/frontend-consumer/react';
import {
  formatCalendarDay,
  formatMonthName,
  formatTokens,
  formatWorkTime,
  QueryState,
} from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useActivityQuery } from '../hooks/use-activity-query';
import { activityWeeks, isActive, monthColumns, streaksOf } from '../lib/analytics-year';

function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="figures m-0 text-2xl leading-none font-medium tracking-[-0.02em] text-fg">
        {value}
      </dd>
    </div>
  );
}

/**
 * The last 52 weeks whatever the range: tokens day by day as a grid of dots,
 * the longest and the current run of active days, how many days were active,
 * and each week's tokens as a bar. A read of its own, so the range above
 * draws without waiting for a year, and a failure here leaves the rest.
 */
export function AnalyticsActivity({ locale }: { locale: string }) {
  const { t } = useTranslation();
  return (
    <QueryState>
      <QueryState.Pending>
        <Panel title={t('analytics.activity.title')}>
          <div aria-hidden className="flex flex-col gap-4">
            <Skeleton shape="sm" className="h-6 w-72" />
            <Skeleton shape="sm" className="h-28 w-full opacity-60" />
            <Skeleton shape="sm" className="h-24 w-full opacity-40" />
          </div>
        </Panel>
      </QueryState.Pending>
      <QueryState.Error fallback={t('analytics.activity.loadFailed')} />
      <QueryState.Data>
        <ActivityYear locale={locale} />
      </QueryState.Data>
    </QueryState>
  );
}

function ActivityYear({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const { data } = useSuspenseAnalytics(useActivityQuery());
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
      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(100%,140px),1fr))] gap-6">
        <Figure
          label={t('analytics.activity.longest')}
          value={t('analytics.activity.days', { count: longest })}
        />
        <Figure
          label={t('analytics.activity.current')}
          value={t('analytics.activity.days', { count: current })}
        />
        <Figure label={t('analytics.activity.activeDays')} value={activeDays} />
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
