import type { WorkMilestonesQuery } from '@oppenheimer/frontend-consumer';
import { useSearchPage } from '@oppenheimer/frontend-web';
import { WORK_MILESTONES_PAGE_SIZE } from '@oppenheimer/shared/schemas/work-analytics';
import { useMemo } from 'react';
import { useWorkAnalyticsQuery } from '../../hooks/use-work-analytics-query';

/**
 * The page of open milestones the address asks for: the Work tab's range and
 * project, and `?page=`; one object per change of any of them.
 */
export function useWorkMilestonesQuery(): WorkMilestonesQuery {
  const range = useWorkAnalyticsQuery();
  const { page } = useSearchPage();
  return useMemo(() => ({ ...range, page, limit: WORK_MILESTONES_PAGE_SIZE }), [range, page]);
}
