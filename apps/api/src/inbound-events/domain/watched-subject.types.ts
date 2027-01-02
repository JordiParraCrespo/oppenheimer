import type { GmailTrackDto, OrganizationId } from '@oppenheimer/shared';

/**
 * A subject some live trigger watches, and what the triggers on it narrow
 * by: each filter value, or `null` for a trigger that takes everything. A
 * tracked mail watch is listed apart, by its trigger, since what it is told
 * depends on what that trigger alone has told before.
 */
export interface WatchedSubject {
  organizationId: OrganizationId;
  subjectRef: string;
  filters: (string | null)[];
  tracked: TrackedWatch[];
}

/** One live tracked mail watch: its trigger, its Gmail query (null for the inbox) and how it tracks. */
export interface TrackedWatch {
  triggerId: string;
  query: string | null;
  track: GmailTrackDto;
}
