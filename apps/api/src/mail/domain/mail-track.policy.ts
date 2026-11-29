import type { GmailTrackDto } from '@oppenheimer/shared';
import type { MailWatchState, TrackedChange, TrackedItem } from './mail-track.types';

/**
 * A tracked mail watch: which item a mail is about and in which
 * state, whether a watch must catch up, and what it has to tell. Pure.
 */

/** The most matching mail one catch-up reads, newest first: a bounded look back, never a replay. */
export const TRACK_CATCH_UP_MAX = 50;

/** The most items a watch remembers; the ones told longest ago are forgotten first. */
export const TRACKED_ITEMS_MAX = 200;

/** The most changes one wake lists; the rest are counted. */
export const TRACK_CHANGES_LISTED_MAX = 20;

const ID_MAX = 64;

/** A mail's envelope, as much of it as tracking reads. */
export interface TrackedMail {
  id: string;
  subject: string;
  snippet: string;
  date: Date | null;
}

/**
 * Whether a watch reads its window again instead of only what arrived: a
 * watch never stored (a first enable, or a trigger rewritten), an account
 * that started again from now (watched afresh, or Gmail no longer keeps its
 * history), or a watch whose last read did not end where this one starts (it
 * was paused while the account's mark moved on, or its last poll failed).
 */
export function needsCatchUp(
  state: MailWatchState | null,
  read: { from: string | null; restarted: boolean },
): boolean {
  return state === null || read.restarted || state.historyId !== read.from;
}

/**
 * Whether a mail a catch-up found is inside its window: Gmail's `newer_than`
 * already says so, and this holds the bound if Gmail's answer ever did not.
 */
export function isWithinCatchUp(receivedAt: Date | null, now: Date, days: number): boolean {
  return receivedAt !== null && now.getTime() - receivedAt.getTime() <= days * DAY_MS;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The Gmail search a catch-up runs: the watch's own query over its window, never spam, trash, drafts, chats or sent mail. */
export function catchUpQuery(query: string | null, days: number): string {
  return `(${query ?? 'in:inbox'}) newer_than:${days}d -in:sent -in:drafts -in:chats`;
}

/**
 * The item a mail is about and the state it says, or null when it names
 * either not at all. The id is the word right after `keyAfter` (past a
 * `:`, `#` or `-`), with a digit in it so a word like "shipped" is never
 * taken for one; the state is the first of `states` it says, as a whole
 * word. The subject is read before the snippet. Literal words only: the
 * text is the sender's.
 */
export function trackedItemOf(mail: TrackedMail, track: GmailTrackDto): TrackedItem | null {
  if (!mail.date) return null;
  const texts = [mail.subject, mail.snippet];
  const key = firstDefined(texts.map((text) => idAfter(text, track.keyAfter)));
  if (!key) return null;
  const said = texts.join('\n');
  const state = track.states.find((phrase) => wordPattern(phrase).test(said));
  return state ? { key, state, messageId: mail.id, at: mail.date } : null;
}

/**
 * What a watch has to tell from the mail it read: each item's latest state,
 * where it differs from what was last told. A mail that repeats an item's
 * state tells nothing, and one older than what was told overwrites nothing,
 * so a catch-up that reads a mail again, or reads one the history already
 * gave, is quiet. Two items are two ids, whatever order or thread they share.
 */
export function trackedChanges(
  told: readonly TrackedItem[],
  mail: readonly TrackedMail[],
  track: GmailTrackDto,
): TrackedChange[] {
  const latest = new Map<string, TrackedItem>();
  for (const item of mail.flatMap((each) => trackedItemOf(each, track) ?? [])) {
    const kept = latest.get(item.key);
    if (!kept || kept.at.getTime() < item.at.getTime()) latest.set(item.key, item);
  }
  const before = new Map(told.map((item) => [item.key, item]));
  return [...latest.values()]
    .flatMap((item): TrackedChange[] => {
      const was = before.get(item.key);
      if (was && (was.state === item.state || was.at.getTime() > item.at.getTime())) return [];
      return [{ ...item, previous: was?.state ?? null }];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** The ledger once these changes are told: newest first, at most `TRACKED_ITEMS_MAX`. */
export function toldItems(
  told: readonly TrackedItem[],
  changes: readonly TrackedChange[],
): TrackedItem[] {
  const byKey = new Map(told.map((item) => [item.key, item]));
  for (const { previous: _previous, ...item } of changes) byKey.set(item.key, item);
  return [...byKey.values()]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, TRACKED_ITEMS_MAX);
}

function idAfter(text: string, keyAfter: string): string | null {
  const pattern = new RegExp(
    `${boundary}${escapeLiteral(keyAfter)}[\\s:#-]*((?=[A-Za-z_-]*\\d)[A-Za-z0-9][A-Za-z0-9_-]{0,${ID_MAX - 1}})(?![A-Za-z0-9_-])`,
    'iu',
  );
  // An id is ASCII, so its upper case is the same length and the same id however it is written.
  return pattern.exec(text)?.[1]?.toUpperCase() ?? null;
}

function wordPattern(phrase: string): RegExp {
  return new RegExp(`${boundary}${escapeLiteral(phrase)}(?![\\p{L}\\p{N}])`, 'iu');
}

const boundary = '(?<![\\p{L}\\p{N}])';

function escapeLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

function firstDefined<T>(values: readonly (T | null)[]): T | null {
  return values.find((value) => value !== null) ?? null;
}
