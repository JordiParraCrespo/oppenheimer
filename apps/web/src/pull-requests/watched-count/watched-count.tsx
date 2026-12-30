import { useWatchedRepositoryCount } from '@oppenheimer/frontend-consumer/react';

/**
 * How many repositories the caller watches: what the settings layout answers
 * the sidebar's count slot with for the Watched repositories row, the API's
 * total. Nothing while the list is unanswered.
 */
export function WatchedCount() {
  const { data: count } = useWatchedRepositoryCount();
  return count === undefined ? null : count;
}
