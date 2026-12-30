'use client';

import { useQuery } from '@oppenheimer/frontend-core/react';
import { keepPreviousData, skipToken, useQueryClient } from '@tanstack/react-query';
import type { MilestoneEntity, MilestonePage, MilestoneWalk } from '../modules/tasks/task.entity';
import { useConsumerApp } from './context';
import {
  PICKER_OPTIONS_LIMIT,
  type PickerRead,
  pickerReadOf,
  useSettledSearch,
} from './picker-search';
import { seedDetails } from './seed-details';
import { type MilestoneSearch, tasksKeys } from './tasks.keys';
import { useMilestoneListQuery } from './tasks.queries';

/**
 * The milestones of the workspace, with their progress, oldest first, walked a
 * page at a time up to a thousand: what the board, the timeline and a task's
 * card look a milestone up in by id. A walk that ended before the last page
 * keeps what it read; the screens that list every milestone say so through
 * {@link useMilestonesStoppedShort}. A picker searches the API instead
 * ({@link useMilestonePicker}).
 */
export function useMilestones<TData = MilestoneEntity[]>(
  options: { select?: (rows: MilestoneEntity[]) => TData } = {},
) {
  const { select } = options;
  return useQuery<MilestoneWalk, Error, TData>({
    ...useMilestoneListQuery(),
    select: (walk) => (select ? select(walk.items) : (walk.items as TData)),
  });
}

/**
 * Why the walk of every milestone ended before the last page, or `null`: a
 * later page failed, or the workspace has more than the walk reads.
 */
export function useMilestonesStoppedShort(): Error | null {
  const { data } = useQuery<MilestoneWalk, Error, Error | null>({
    ...useMilestoneListQuery(),
    select: (walk) => walk.stoppedShort,
  });
  return data ?? null;
}

/**
 * A picker's milestones for `search` (settled): the first
 * {@link PICKER_OPTIONS_LIMIT} matches, oldest first, and how many match in
 * all. The answer on screen stays while the next search is on its way.
 */
export function useMilestoneOptions(search: MilestoneSearch = { term: '' }) {
  const app = useConsumerApp();
  const queryClient = useQueryClient();
  return useQuery<MilestonePage, Error>({
    queryKey: tasksKeys.milestoneOptions(search),
    queryFn: async () => {
      const askedAt = Date.now();
      const page = await app.tasks.findMilestonePage({
        ...(search.projectIds ? { projectIds: search.projectIds } : {}),
        ...(search.term ? { q: search.term } : {}),
        limit: PICKER_OPTIONS_LIMIT,
      });
      seedDetails(queryClient, page.items, tasksKeys.milestoneDetail, askedAt);
      return page;
    },
    placeholderData: keepPreviousData,
  });
}

/**
 * A milestone picker's search, as the reader types, within `projectIds`
 * (absent is every project): `search` takes each change of the typed text,
 * and once typing settles the API is asked for the first matches
 * (`PickerRead`).
 */
export function useMilestonePicker(projectIds?: readonly string[]): PickerRead<MilestoneEntity> {
  const settled = useSettledSearch();
  return pickerReadOf(
    settled,
    useMilestoneOptions({ ...(projectIds ? { projectIds } : {}), term: settled.term }),
  );
}

/**
 * One milestone, by id, for a reader that draws its own loading: a pick a
 * picker's page does not hold, or the milestone a dialog edits. A list read
 * already holds it, so it renders from there and asks only for one no list
 * has read. Nothing is asked while `id` is undefined.
 */
export function useMilestone(id: string | undefined) {
  const app = useConsumerApp();
  return useQuery<MilestoneEntity, Error>({
    queryKey: tasksKeys.milestoneDetail(id),
    queryFn: id ? () => app.tasks.findMilestone(id) : skipToken,
  });
}
