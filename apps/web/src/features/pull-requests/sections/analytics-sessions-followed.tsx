import { Panel, PanelGrid, StatCard } from '@oppenheimer/design-system-web';
import type { PullRequestAnalytics } from '@oppenheimer/frontend-consumer';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { percentOf } from '../lib/analytics-view';
import { formatHours } from '../lib/view';

/**
 * What sessions did with pull requests: the ones an agent followed and the
 * share merged, and the ones reviewed in a session with how long each review
 * took. A review still running has no time yet and is counted apart; a share
 * over nothing is drawn as unmeasured, never as 0%.
 */
export function AnalyticsSessionsFollowed({
  data,
}: {
  data: Pick<PullRequestAnalytics, 'agentFunnel' | 'reviewSessions' | 'complete'>;
}) {
  const { t } = useTranslation();
  const { agentFunnel: funnel, reviewSessions: reviews } = data;
  const merged = percentOf(funnel.mergedShare);
  const muted = (text: string) => <span className="text-xs text-fg-muted">{text}</span>;

  return (
    <PanelGrid>
      <Panel
        title={t('pullRequests.analytics.funnel.title')}
        meta={t('pullRequests.analytics.funnel.meta')}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <StatCard
            label={t('pullRequests.analytics.funnel.followed')}
            value={funnel.followed}
            detail={muted(
              funnel.followed
                ? t('pullRequests.analytics.funnel.followedOutcome', {
                    merged: funnel.merged,
                    closed: funnel.closed,
                  })
                : t('pullRequests.analytics.funnel.noneFollowed'),
            )}
          />
          <StatCard
            label={t('pullRequests.analytics.funnel.merged')}
            value={merged ?? t('pullRequests.analytics.none')}
            detail={muted(
              merged === null
                ? t('pullRequests.analytics.funnel.mergedUnmeasured')
                : // A capped closed read may have missed a merge: the share is then a floor.
                  t(
                    data.complete
                      ? 'pullRequests.analytics.funnel.mergedOf'
                      : 'pullRequests.analytics.funnel.mergedAtLeast',
                    { count: funnel.followed },
                  ),
            )}
          />
        </div>
        {funnel.notClosed > 0 ? (
          <p className="m-0 text-xs text-fg-muted">
            {t('pullRequests.analytics.funnel.notClosed', { count: funnel.notClosed })}
          </p>
        ) : null}
      </Panel>
      <Panel
        title={t('pullRequests.analytics.reviews.title')}
        meta={t('pullRequests.analytics.reviews.meta')}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <StatCard
            label={t('pullRequests.analytics.reviews.started')}
            value={reviews.started}
            detail={muted(
              reviews.started === 0
                ? t('pullRequests.analytics.reviews.noneStarted')
                : reviews.open
                  ? t('pullRequests.analytics.reviews.stillOpen', { count: reviews.open })
                  : t('pullRequests.analytics.reviews.allStopped'),
            )}
          />
          <StatCard
            label={t('pullRequests.analytics.reviews.median')}
            value={formatHours(reviews.medianHours)}
            detail={muted(
              reviews.p75Hours !== null
                ? t('pullRequests.analytics.reviews.p75', { hours: formatHours(reviews.p75Hours) })
                : reviews.started
                  ? t('pullRequests.analytics.reviews.noneStopped')
                  : t('pullRequests.analytics.reviews.noneToMeasure'),
            )}
          />
        </div>
        {reviews.latest.length ? (
          <div className="flex flex-col gap-1">
            <h3 className="m-0 mb-1 text-sm font-medium text-fg">
              {t('pullRequests.analytics.reviews.latest')}
            </h3>
            <ul className="m-0 flex list-none flex-col p-0">
              {reviews.latest.map((review) => (
                <li
                  key={review.sessionId}
                  className="flex min-w-0 items-baseline gap-3 border-t border-border-subtle py-2.5 text-[13.5px]"
                >
                  <Link
                    to="/sessions/$sessionId"
                    params={{ sessionId: review.sessionId }}
                    className="min-w-0 flex-1 truncate text-fg hover:underline"
                  >
                    #{review.number} {review.title}
                  </Link>
                  <span className="figures shrink-0 text-xs text-fg-muted">
                    {review.hours === null
                      ? t('pullRequests.analytics.reviews.open')
                      : formatHours(review.hours)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="m-0 text-sm text-fg-muted">{t('pullRequests.analytics.reviews.empty')}</p>
        )}
        {reviews.started > reviews.latest.length && reviews.latest.length ? (
          <p className="m-0 text-xs text-fg-muted">
            {t('pullRequests.analytics.reviews.more', {
              count: reviews.started - reviews.latest.length,
            })}
          </p>
        ) : null}
      </Panel>
    </PanelGrid>
  );
}
