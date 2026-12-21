import { useMilestonePicker } from '@oppenheimer/frontend-consumer/react';
import { useState } from 'react';
import type { MilestoneFieldSearch } from '../forms/task-milestone-row';

/**
 * The task dialog's Milestone field, searched on the API as the reader types
 * (`useMilestonePicker`), within the project picked above it: `projectId` is
 * the one the form starts on, and a pick of another moves the search there.
 */
export function useMilestoneFieldSearch(projectId: string | undefined): MilestoneFieldSearch {
  const [moved, setMoved] = useState<string | null>(null);
  const scope = moved ?? projectId;
  const picker = useMilestonePicker(scope ? [scope] : undefined);
  return {
    milestones: picker.items,
    onQueryChange: picker.search,
    loading: picker.loading,
    more: picker.more,
    failed: picker.failed !== null,
    retry: picker.retry,
    onProjectChange: setMoved,
  };
}
