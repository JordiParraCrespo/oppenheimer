import { searchPage } from '@oppenheimer/frontend-web';
import { z } from 'zod';

/**
 * The status pills of the Automations and Bot routines tabs. A running item
 * is active unless it is paused: running is what it is doing now, paused is
 * whether its triggers fire.
 */
export const STATUS_TABS = ['all', 'active', 'paused'] as const;
export type StatusTab = (typeof STATUS_TABS)[number];

/** What an automation or a routine can be started by, in the order the trigger facet lists them. */
const TRIGGER_SOURCES = ['schedule', 'gmail', 'github', 'webhook'] as const;
export type TriggerSource = (typeof TRIGGER_SOURCES)[number];

/**
 * The search fields every filtered list shares, for its route's schema to
 * spread beside its owner facet. A value a field does not accept reads as
 * absent, which is the default, never as an error that fails the route.
 */
export const listSearchFields = {
  status: z.enum(STATUS_TABS).optional().catch(undefined),
  trigger: z.enum(TRIGGER_SOURCES).optional().catch(undefined),
  page: searchPage,
};

/**
 * What a list's filter row reads and writes: its state in the URL, and a
 * setter per facet. A facet that changes goes back to the first page.
 */
export interface ListFilters {
  state: ListFilterState;
  /** The page the API is asked for, from 1. */
  page: number;
  dirty: boolean;
  setStatus: (status: StatusTab) => void;
  setOwner: (owner: string | null) => void;
  setTrigger: (trigger: TriggerSource | null) => void;
  setPage: (page: number) => void;
  clear: () => void;
}

/** A list's filters: the status pill, the one facet the list is grouped by (a bot, a project), the trigger. */
export interface ListFilterState {
  status: StatusTab;
  owner: string | null;
  trigger: TriggerSource | null;
}

/** The sources of the API's facet the Trigger facet has a label for, in its order. */
export function knownTriggerSources(sources: readonly string[]): TriggerSource[] {
  return TRIGGER_SOURCES.filter((source) => sources.includes(source));
}
