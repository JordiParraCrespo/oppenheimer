import { searchFlag, searchText } from '@oppenheimer/frontend-web';
import { z } from 'zod';

/** The list's Type facet, in the frame's order; `all` is no key. */
export const INBOX_TYPES = [
  'all',
  'pull',
  'bots',
  'session',
  'run',
  'report',
  'task',
  'connection',
] as const;
export type InboxTypeFilter = (typeof INBOX_TYPES)[number];

/** The Type options the Inbox offers: Pull requests only while they are shown. */
export function typesFor(pullsShown: boolean): readonly InboxTypeFilter[] {
  return pullsShown ? INBOX_TYPES : INBOX_TYPES.filter((type) => type !== 'pull');
}

/** A type the Inbox does not offer now (a link to Pull requests while they are hidden) reads as All. */
export function offeredType(type: InboxTypeFilter, pullsShown: boolean): InboxTypeFilter {
  return typesFor(pullsShown).includes(type) ? type : 'all';
}

/** The Project facet's first option: every project. Not a search value: it is no key. */
export const ALL_PROJECTS = 'all';

/** The Project facet's value for an item no project holds. */
export const NO_PROJECT = 'none';

/**
 * `/inbox`'s search: the item in the reading pane, the list's words
 * (`q`) and its facets, so a narrowed Inbox is a link. A value the schema does not accept reads as
 * absent, which is the default. Show done is off unless `done` asks for it:
 * what is marked done leaves the list.
 */
export const inboxSearchSchema = z.object({
  item: searchText,
  q: searchText,
  // `approval` was Bots' value before a bot's notices joined its approvals
  // there: a link saved with it still opens Bots.
  type: z
    .preprocess((value) => (value === 'approval' ? 'bots' : value), z.enum(INBOX_TYPES).optional())
    .catch(undefined),
  project: searchText,
  done: searchFlag,
});
export type InboxSearch = z.infer<typeof inboxSearchSchema>;
