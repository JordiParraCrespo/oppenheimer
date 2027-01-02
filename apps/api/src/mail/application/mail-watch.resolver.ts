import { Injectable } from '@nestjs/common';
import type { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import { isNewArrival, takenMessages, watchedQuery } from '../domain/mail-watch.policy';
import {
  type GmailDeliveryPayload,
  toGmailDelivery,
} from '../infrastructure/gmail-event-normalizer.util';
import type { GmailNewMail } from '../infrastructure/gmail-provider.port';
import { GmailCallResolver } from './gmail-call.resolver';

/** The most new messages one account's read takes; the rest wait for the next minute. */
const NEW_MAIL_PER_READ = 50;

/** One read of a watched mailbox: the mark it read from, the mark to move to, and what it took. */
export interface MailWatchRead {
  /** Null for an account read for the first time. */
  from: string | null;
  to: string;
  /** The new messages some trigger takes; null when none does. */
  delivery: GmailDeliveryPayload | null;
  /** What arrived since `from`, for the tracked watches; null when the account started again from now. */
  arrived: Pick<GmailNewMail, 'messageIds' | 'inboxIds'> | null;
  /** Gmail no longer kept the history `from` pointed at: the read started again from now. */
  historyReset: boolean;
}

/**
 * Reads what arrived in one watched Gmail account since its mark:
 * `users.history.list` from the stored
 * `historyId`, each watched query run as a Gmail search crossed with what
 * arrived, and the envelopes of what some trigger takes. An account read for
 * the first time, or whose history Gmail no longer keeps, starts from now
 * and takes nothing; a message Gmail received too long ago to be new mail
 * is never taken, however far behind the mark was. Writes nothing: the
 * caller delivers and moves the mark.
 */
@Injectable()
export class MailWatchResolver {
  constructor(private readonly gmail: GmailCallResolver) {}

  read(
    connection: GmailConnectionEntity,
    filters: readonly (string | null)[],
    now: Date,
  ): Promise<MailWatchRead> {
    return this.gmail.call(connection, async (provider, grant) => {
      const from = connection.historyId;
      const mail = from ? await provider.newMessages(grant, from, NEW_MAIL_PER_READ) : null;
      if (!mail) {
        const to = await provider.currentHistoryId(grant);
        return { from, to, delivery: null, arrived: null, historyReset: from !== null };
      }
      const queries = mail.messageIds.length > 0 ? filters.filter((f) => f !== null) : [];
      const matches = new Map(
        await Promise.all(
          queries.map(async (query) => {
            const ids = await provider.matchingIds(grant, watchedQuery(query), mail.messageIds);
            return [query, ids] as const;
          }),
        ),
      );
      const taken = takenMessages(mail, filters, matches);
      const summaries = (
        await provider.readSummaries(
          grant,
          taken.map(({ id }) => id),
        )
      ).filter((summary) => isNewArrival(summary.date, now));
      return {
        from,
        to: mail.historyId,
        delivery: summaries.length > 0 ? toGmailDelivery(connection, summaries, taken, now) : null,
        arrived: { messageIds: mail.messageIds, inboxIds: mail.inboxIds },
        historyReset: false,
      };
    });
  }
}
