'use client';

import type {
  RunHistoryFilter,
  RunsFilter,
  TriggerInput,
} from '../modules/automations/automation.entity';
import type { AutomationsFilter } from '../modules/automations/automations.repository';

type GithubTriggerInput = Extract<TriggerInput, { source: 'github' }>;

/**
 * Query key factory for the `automations` feature. What each write refreshes
 * is `settleAutomation` in `automations.queries.ts`.
 */
export const automationsKeys = {
  all: ['automations'] as const,
  /** Every read of the list, whatever its shape: a write that adds or removes a row refreshes them all. */
  lists: () => [...automationsKeys.all, 'list'] as const,
  /** One page of the table, under its filters. */
  page: (filter: AutomationsFilter) => [...automationsKeys.lists(), 'page', filter] as const,
  /** The sidebar's pages, read one after the other under its search. */
  feed: (q: string) => [...automationsKeys.lists(), 'feed', q] as const,
  /** A picker's first matches for what was typed. */
  options: (q: string) => [...automationsKeys.lists(), 'options', q] as const,
  /** Every scheduled, unpaused automation, walked page by page (the calendar). */
  scheduled: () => [...automationsKeys.lists(), 'scheduled'] as const,
  details: () => [...automationsKeys.all, 'detail'] as const,
  detail: (id: string | undefined) => [...automationsKeys.details(), id] as const,
  runs: () => [...automationsKeys.all, 'runs'] as const,
  runList: (filter: RunsFilter) => [...automationsKeys.runs(), 'list', filter] as const,
  /** Every run a filter matches, walked page by page (the Inbox's failed runs). */
  runWalk: (filter: Omit<RunsFilter, 'page' | 'limit'>) =>
    [...automationsKeys.runs(), 'walk', filter] as const,
  history: (filter: RunHistoryFilter) => [...automationsKeys.runs(), 'history', filter] as const,
  preview: (trigger: GithubTriggerInput | undefined) =>
    [...automationsKeys.all, 'preview', trigger] as const,
};
