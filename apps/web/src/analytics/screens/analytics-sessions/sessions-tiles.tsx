import { KpiGrid } from '@oppenheimer/design-system-web';
import type { SessionAnalytics } from '@oppenheimer/frontend-consumer';
import { formatPoints, formatWorkTime } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsTile } from '../../components/analytics-tile';
import { SESSION_FIGURES as FIGURES, sumByDay } from '../../lib/kpi-figures';
import { formatWait } from '../../lib/sessions-view';

/**
 * The Sessions tab's headline, a tile a figure: what started, how long the
 * agents worked and waited on you, how fast you answered, what failed or
 * restarted, sessions per task and the pull requests followed. A time no
 * agent reported says so, never 0, and draws no sparkline; a day with no
 * answer is a gap in the answer time's.
 */
export function SessionsTiles({ data, locale }: { data: SessionAnalytics; locale: string }) {
  const { t } = useTranslation();
  const { totals } = data;
  const measuredDetail =
    totals.measuredSessions === 0
      ? t('analytics.sessions.cards.notMeasuredDetail')
      : t('analytics.sessions.cards.measuredDetail', {
          measured: totals.measuredSessions,
          count: totals.sessions,
        });
  const time = (seconds: number | null) =>
    seconds === null ? t('analytics.sessions.notMeasured') : formatWorkTime(seconds, locale);
  const count = (value: number) => formatPoints(value, locale, 0);
  const total = t('analytics.kpi.total');
  const { failed, ...origins } = data.startsByDay;

  return (
    <KpiGrid>
      <AnalyticsTile
        figure={FIGURES.waited}
        value={time(totals.blockedSeconds)}
        unit={totals.blockedSeconds === null ? undefined : total}
        series={totals.blockedSeconds === null ? undefined : data.blockedByDay}
        detail={measuredDetail}
      />
      <AnalyticsTile
        figure={FIGURES.answer}
        series={
          totals.answerMedianSeconds === null
            ? undefined
            : data.waitingByDay.map((day) => day.medianSeconds)
        }
        value={
          totals.answerMedianSeconds === null
            ? t('analytics.sessions.cards.noAnswers')
            : formatWait(totals.answerMedianSeconds, locale)
        }
        detail={
          totals.answerP75Seconds === null
            ? t('analytics.sessions.cards.noAnswersDetail')
            : t('analytics.sessions.cards.answerDetail', {
                value: formatWait(totals.answerP75Seconds, locale),
                count: totals.answers,
              })
        }
      />
      <AnalyticsTile
        figure={FIGURES.working}
        value={time(totals.workingSeconds)}
        unit={totals.workingSeconds === null ? undefined : total}
        series={totals.workingSeconds === null ? undefined : data.workingByDay}
        detail={measuredDetail}
      />
      <AnalyticsTile
        figure={FIGURES.started}
        value={count(totals.started)}
        unit={total}
        series={sumByDay(data.days.length, Object.values(origins))}
        detail={t('analytics.sessions.cards.startedDetail', { count: totals.sessions })}
      />
      <AnalyticsTile
        figure={FIGURES.failedStarts}
        value={count(totals.failedStarts)}
        unit={total}
        series={failed}
      />
      <AnalyticsTile figure={FIGURES.restarts} value={count(totals.restarts)} />
      <AnalyticsTile
        figure={FIGURES.perTask}
        value={
          totals.sessionsPerTask === null
            ? t('analytics.sessions.cards.perTaskNone')
            : formatPoints(totals.sessionsPerTask, locale, 1)
        }
        detail={
          totals.sessionsPerTask === null
            ? t('analytics.sessions.cards.perTaskNoneDetail')
            : t('analytics.sessions.cards.perTaskDetail', { count: totals.tasks })
        }
      />
      <AnalyticsTile
        figure={FIGURES.pulls}
        value={count(totals.pullsFollowed)}
        detail={t('analytics.sessions.cards.pullsDetail')}
      />
    </KpiGrid>
  );
}
