import type { BotAnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { viewerTimeZone } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { daysOf } from '../lib/analytics-search';
import { useAnalyticsRange, useAnalyticsToday } from './use-analytics-view';

/** The Bots tab's read: the range's days in the reader's zone. Bots have no project, so none is sent. */
export function useBotAnalyticsQuery(): BotAnalyticsQuery {
  const { range } = useAnalyticsRange();
  const today = useAnalyticsToday();
  return useMemo(() => ({ ...daysOf(range, today), timeZone: viewerTimeZone() }), [range, today]);
}
