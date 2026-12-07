import type { SessionAnalytics } from '@oppenheimer/frontend-consumer';
import { formatPoints, formatWorkTime } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { formatWait } from '../lib/sessions-view';
import { AnalyticsKpi } from './analytics-kpi';

/**
 * The Sessions tab's headline, a tile a figure: what started, how long the
 * agents worked and waited on you, how fast you answered, what failed or
 * restarted, sessions per task and the pull requests followed. A time no
 * agent reported says so, never 0.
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

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <AnalyticsKpi
        label={t('analytics.sessions.cards.waited')}
        value={time(totals.blockedSeconds)}
        detail={measuredDetail}
      />
      <AnalyticsKpi
        label={t('analytics.sessions.cards.answer')}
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
      <AnalyticsKpi
        label={t('analytics.sessions.cards.working')}
        value={time(totals.workingSeconds)}
        detail={measuredDetail}
      />
      <AnalyticsKpi
        label={t('analytics.sessions.cards.started')}
        value={count(totals.started)}
        detail={t('analytics.sessions.cards.startedDetail', { count: totals.sessions })}
      />
      <AnalyticsKpi
        label={t('analytics.sessions.cards.failedStarts')}
        value={count(totals.failedStarts)}
      />
      <AnalyticsKpi label={t('analytics.sessions.cards.restarts')} value={count(totals.restarts)} />
      <AnalyticsKpi
        label={t('analytics.sessions.cards.perTask')}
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
      <AnalyticsKpi
        label={t('analytics.sessions.cards.pulls')}
        value={count(totals.pullsFollowed)}
        detail={t('analytics.sessions.cards.pullsDetail')}
      />
    </div>
  );
}
