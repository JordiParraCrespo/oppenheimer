import type { BotAnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { viewerTimeZone } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { useAnalyticsRange } from '../../../hooks/use-analytics-view';

/** The Bots tab's read: the range's days in the reader's zone. Bots have no project, so none is sent. */
export function useBotAnalyticsQuery(): BotAnalyticsQuery {
  const { days } = useAnalyticsRange();
  return useMemo(
    () => ({ from: days.from, to: days.to, timeZone: viewerTimeZone() }),
    [days.from, days.to],
  );
}
