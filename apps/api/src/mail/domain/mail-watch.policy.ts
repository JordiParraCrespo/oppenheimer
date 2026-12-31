import type { GmailWatchFailure, GmailWatchState, OrganizationId } from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import { MailErrors } from './mail.errors';

/**
 * Which new mail a watching routine takes:
 * its Gmail query, run by Gmail itself on recent mail, so a routine's
 * condition is written the way a search is.
 */

/** How long ago a message may have reached the account and still be new mail. */
export const NEW_MAIL_MAX_AGE_DAYS = 2;

/** A watched query as it is asked of Gmail: only recent mail, where the new mail is. */
export function watchedQuery(query: string): string {
  return `(${query}) newer_than:${NEW_MAIL_MAX_AGE_DAYS}d`;
}

/**
 * Whether a message Gmail received at `receivedAt` is still new mail at
 * `now`. However the history mark came to lag (a backlog, an outage),
 * mail older than this wakes nothing, and neither does one Gmail gives no
 * time for: the guard holds only if nothing passes it unchecked.
 */
export function isNewArrival(receivedAt: Date | null, now: Date): boolean {
  return (
    receivedAt !== null &&
    Time.fromDate(now)
      .since(Time.fromDate(receivedAt))
      .compareTo(Duration.days(NEW_MAIL_MAX_AGE_DAYS)) <= 0
  );
}

/** The watched queries whose answers name a message. */
export function matchedQueries(
  messageId: string,
  answers: ReadonlyMap<string, readonly string[]>,
): string[] {
  return [...answers].flatMap(([query, ids]) => (ids.includes(messageId) ? [query] : []));
}

/**
 * The new messages some trigger takes, each with the queries it matched and
 * whether it reached the inbox: a trigger that watches for any mail takes
 * what arrived in the inbox, one with a query what its query matched. Which
 * triggers a message then fires is decided on those two facts
 * (`matchesTriggerFilter`), so mail a query took never wakes "any mail".
 */
export function takenMessages(
  mail: { messageIds: readonly string[]; inboxIds: readonly string[] },
  filters: readonly (string | null)[],
  answers: ReadonlyMap<string, readonly string[]>,
): { id: string; matched: string[]; inbox: boolean }[] {
  const anyMail = filters.includes(null);
  return mail.messageIds
    .map((id) => ({ id, matched: matchedQueries(id, answers), inbox: mail.inboxIds.includes(id) }))
    .filter(({ matched, inbox }) => matched.length > 0 || (anyMail && inbox));
}

/**
 * The accounts a poll reads, each with what the triggers that watch it ask
 * (their filters, their tracked watches): a trigger reads only an account of
 * its own workspace, so a subject naming another workspace's connection
 * reads nothing.
 */
export function watchedConnections<
  C extends { id: string; organizationId: OrganizationId },
  S extends { organizationId: OrganizationId; subjectRef: string },
>(connections: readonly C[], watched: readonly S[]): { connection: C; subject: S }[] {
  return connections.flatMap((connection) => {
    const subject = watched.find(
      (each) =>
        each.subjectRef === connection.id && each.organizationId === connection.organizationId,
    );
    return subject ? [{ connection, subject }] : [];
  });
}

/** How the minute's poll last went for one watched account: no message, sender or subject. */
export interface GmailWatchCheck {
  checkedAt: Date | null;
  failedAt: Date | null;
  failure: GmailWatchFailure | null;
  historyResetAt: Date | null;
}

/** How long a reset of the poll's mark is still said: long enough to be read the next morning. */
export const HISTORY_RESET_SHOWN_MS = Duration.days(1).toMilliseconds();

/**
 * How a watched account stands, apart from what its routines did: a dropped
 * grant is `disconnected` whatever the poll last saw; a latest read that failed
 * is `failing` (so silence is never read as "nothing arrived"); a mark Gmail
 * stopped keeping within the last day is `history_reset`; a read that worked is
 * `ok`; no read yet is `unchecked`.
 */
export function watchStateOf(
  status: 'active' | 'revoked',
  check: GmailWatchCheck | null,
  now: Date,
): GmailWatchState {
  if (status === 'revoked') return 'disconnected';
  if (!check || (!check.checkedAt && !check.failedAt)) return 'unchecked';
  // A failure as late as the last good read is from that same poll: it holds.
  if (check.failedAt && (!check.checkedAt || check.failedAt >= check.checkedAt)) return 'failing';
  if (
    check.historyResetAt &&
    Time.fromDate(now)
      .since(Time.fromDate(check.historyResetAt))
      .compareTo(Duration.milliseconds(HISTORY_RESET_SHOWN_MS)) < 0
  ) {
    return 'history_reset';
  }
  return 'ok';
}

/** Which failure a poll's read of an account was, by the code of mail's error it threw. */
export function watchFailureOf(error: unknown): GmailWatchFailure {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  if (code === MailErrors.GMAIL_NOT_CONNECTED.code) return 'disconnected';
  if (code === MailErrors.GMAIL_RATE_LIMITED.code) return 'rate_limited';
  return 'unavailable';
}
