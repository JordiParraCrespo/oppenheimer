import { useNow } from '@oppenheimer/design-system-web';
import type { WorkAnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { todayIn, viewerTimeZone } from '@oppenheimer/frontend-web';
import { useSearch } from '@tanstack/react-router';
import { useMemo } from 'react';
import { workDaysOf } from '../lib/work-analytics';

/**
 * The Work tab's read: the range (or picked days) and project every Analytics
 * tab shares, in the address (7 days and every project when it names none), in the reader's
 * zone. `today` is checked each minute, so the read moves on at midnight. The
 * header changes both; this tab only reads them.
 */
export function useWorkAnalyticsQuery(): WorkAnalyticsQuery {
  const search = useSearch({ from: '/_authenticated/analytics' });
  const today = todayIn(useNow(60_000));
  const { from, to } =
    search.from && search.to
      ? { from: search.from, to: search.to }
      : workDaysOf(search.range ?? 'd7', today);
  const projectId = search.project;
  return useMemo(
    () => ({ from, to, timeZone: viewerTimeZone(), ...(projectId ? { projectId } : {}) }),
    [from, to, projectId],
  );
}
