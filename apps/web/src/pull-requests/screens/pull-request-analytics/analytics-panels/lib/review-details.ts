import type { PullRequestAnalytics } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';
import { formatHours } from './view';

type Reviews = PullRequestAnalytics['reviewSessions'];

/** The line under Reviews started: how many are still open, since those have no time yet. */
export function startedDetail(reviews: Reviews, t: TFunction): string {
  if (reviews.started === 0) return t('pullRequests.analytics.reviews.noneStarted');
  return reviews.open
    ? t('pullRequests.analytics.reviews.stillOpen', { count: reviews.open })
    : t('pullRequests.analytics.reviews.allStopped');
}

/** The line under the median review: the 75th percentile, or why there is nothing to measure. */
export function medianDetail(reviews: Reviews, t: TFunction): string {
  if (reviews.p75Hours !== null) {
    return t('pullRequests.analytics.reviews.p75', { hours: formatHours(reviews.p75Hours) });
  }
  return reviews.started
    ? t('pullRequests.analytics.reviews.noneStopped')
    : t('pullRequests.analytics.reviews.noneToMeasure');
}
