import type { GmailTrackDto } from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import type { MailWatchState, TrackedChange, TrackedItem } from './mail-track.types';

/**
 * A tracked mail watch: which item a mail is about and in which
 * state, whether a watch must catch up, and what it has to tell. Pure.
 */

/** The most matching mail one catch-up reads, newest first: a bounded look back, never a replay. */
export const TRACK_CATCH_UP_MAX = 50;

/**
 * A catch-up's page: a search reads every result's envelope at once, and
 * Gmail's call limiter runs eight and queues no more than forty, so a page
 * of fifty would be refused whole.
 */
export const TRACK_CATCH_UP_PAGE = 8;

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
  return (
    receivedAt !== null &&
    Time.fromDate(now).since(Time.fromDate(receivedAt)).compareTo(Duration.days(days)) <= 0
  );
}

/** The Gmail search a catch-up runs: the watch's own query over its window, never spam, trash, drafts, chats or sent mail. */
export function catchUpQuery(query: string | null, days: number): string {
  return `(${query ?? 'in:inbox'}) newer_than:${days}d -in:sent -in:drafts -in:chats`;
}

/**
 * The item a mail is about and the state it says, or null when it names
 * either not at all. The id is the word right after `keyAfter` (past a
 * `:`, `#` or `-`), with a digit in it so a word like "shipped" is never
 * taken for one. The state is the one of `states` it says first, as a whole
 * word, subject before snippet, and the list's order breaks a tie; a state
 * said right after a word that puts it off or denies it ("will be
 * delivered", "not delivered") is not said, so a mail that only promises a
 * state is read by what it does say, or not at all. Literal words only: the
 * text is the sender's.
 */
export function trackedItemOf(mail: TrackedMail, track: GmailTrackDto): TrackedItem | null {
  if (!mail.date) return null;
  const texts = [mail.subject, mail.snippet];
  const key = firstDefined(texts.map((text) => idAfter(text, track.keyAfter)));
  if (!key) return null;
  const state = firstDefined(texts.map((text) => stateSaid(text, track.states)));
  return state ? { key, state, messageId: mail.id, at: mail.date } : null;
}

/**
 * What a watch read from its mail: each item's latest mail newer than the one
 * it last kept (`seen`, the ledger's next entries), and of those the ones
 * whose state differs from what was last told (`changes`, what it wakes
 * for). A mail that repeats an item's state tells nothing but still moves the
 * item's time on, so an older mail arriving after it cannot put an earlier
 * state back; one older than what was kept changes nothing. A catch-up that
 * reads a mail again, or reads one the history already gave, is quiet. Two
 * items are two ids, whatever order or thread they share.
 */
export function trackedRead(
  told: readonly TrackedItem[],
  mail: readonly TrackedMail[],
  track: GmailTrackDto,
): { seen: TrackedItem[]; changes: TrackedChange[] } {
  const latest = new Map<string, TrackedItem>();
  for (const item of mail.flatMap((each) => trackedItemOf(each, track) ?? [])) {
    const kept = latest.get(item.key);
    if (!kept || kept.at.getTime() < item.at.getTime()) latest.set(item.key, item);
  }
  const before = new Map(told.map((item) => [item.key, item]));
  const seen = [...latest.values()]
    .filter((item) => {
      const was = before.get(item.key);
      return !was || was.at.getTime() < item.at.getTime();
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const changes = seen.flatMap((item): TrackedChange[] => {
    const was = before.get(item.key);
    return was?.state === item.state ? [] : [{ ...item, previous: was?.state ?? null }];
  });
  return { seen, changes };
}

/** The ledger once these items are kept: newest first, at most `TRACKED_ITEMS_MAX`. */
export function toldItems(
  told: readonly TrackedItem[],
  seen: readonly TrackedItem[],
): TrackedItem[] {
  const byKey = new Map(told.map((item) => [item.key, item]));
  for (const { key, state, messageId, at } of seen) byKey.set(key, { key, state, messageId, at });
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

/**
 * The words that, right before a state, say it has not happened: "will be
 * delivered", "not shipped", "has not been delivered", "not yet shipped",
 * "isn't delivered", "is being delivered".
 */
const NOT_YET =
  /(?:^|[^\p{L}\p{N}])(?:not|never|be|being|will|to|expected|estimated|scheduled|\p{L}+n['’]t)(?:[^\p{L}\p{N}]+(?:been|yet|be|being))?[^\p{L}\p{N}]+$/iu;
/(?:^|[^\p{L}\p{N}])(?:not|never|be|will|to|expected|estimated|scheduled)[^\p{L}\p{N}]+$/iu;

/** The state a text says first, or null; one put off or denied is not said. */
function stateSaid(text: string, states: readonly string[]): string | null {
  let first: { state: string; at: number } | null = null;
  for (const state of states) {
    const pattern = new RegExp(`${boundary}${escapeLiteral(state)}(?![\\p{L}\\p{N}])`, 'giu');
    for (const match of text.matchAll(pattern)) {
      if (first && match.index >= first.at) break;
      // Only the few words before it decide, so a long text costs no more than its matches.
      if (NOT_YET.test(text.slice(Math.max(0, match.index - 24), match.index))) continue;
      first = { state, at: match.index };
      break;
    }
  }
  return first?.state ?? null;
}

const boundary = '(?<![\\p{L}\\p{N}])';

function escapeLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

function firstDefined<T>(values: readonly (T | null)[]): T | null {
  return values.find((value) => value !== null) ?? null;
}
