import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import type { TrackedWatch } from '../../automations/domain/automation-read.types';
import { ReceiveInboundDeliveryCommand } from '../../inbound-events/commands/receive-inbound-delivery/receive-inbound-delivery.command';
import type { MailWatchStateRepositoryPort } from '../database/mail-watch-state.repository.port';
import type { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import {
  catchUpQuery,
  isWithinCatchUp,
  needsCatchUp,
  TRACK_CATCH_UP_MAX,
  TRACK_CATCH_UP_PAGE,
  TRACK_CHANGES_LISTED_MAX,
  toldItems,
  trackedRead,
} from '../domain/mail-track.policy';
import type { MailWatchState } from '../domain/mail-track.types';
import { isNewArrival, watchedQuery } from '../domain/mail-watch.policy';
import {
  GMAIL_TRACK_DELIVERY_EVENT,
  toGmailTrackDelivery,
} from '../infrastructure/gmail-event-normalizer.util';
import type { GmailMessageSummary } from '../infrastructure/gmail-provider.port';
import { MAIL_WATCH_STATE_REPOSITORY } from '../mail.di-tokens';
import { GmailCallResolver } from './gmail-call.resolver';
import type { MailWatchRead } from './mail-watch.resolver';

/**
 * The tracked watches of one account, after its history was read: each
 * reads what arrived for it, or, on a first watch, a re-enable or a gap in
 * its own reads, the last few days of its query once (a bounded catch-up,
 * after the account's mark was taken, so nothing falls between the two and
 * an overlap is quiet), works out which items changed against what it last
 * told, and hands those to the hub as one delivery for its trigger alone.
 * Its ledger is claimed first, at the version it was read at, and only the
 * poll that moved it delivers: of two polls that overlap, the one that lost
 * tells nothing, however its read differed. A delivery that fails puts the
 * ledger back with no mark, so the next poll catches up and tells it again.
 * One watch failing does not stop the others.
 */
@Injectable()
export class MailTrackResolver {
  private readonly logger = new Logger(MailTrackResolver.name);

  constructor(
    private readonly gmail: GmailCallResolver,
    private readonly commandBus: CommandBus,
    @Inject(MAIL_WATCH_STATE_REPOSITORY)
    private readonly states: MailWatchStateRepositoryPort,
  ) {}

  /** Answers how many watches had something to tell. */
  async track(
    connection: GmailConnectionEntity,
    watches: readonly TrackedWatch[],
    read: MailWatchRead,
    now: Date,
  ): Promise<number> {
    if (watches.length === 0) return 0;
    const stored = await this.states.findMany(watches.map((watch) => watch.triggerId));
    let told = 0;
    // One after another: they share the account's quota.
    for (const watch of watches) {
      const state = stored.find((each) => each.triggerId === watch.triggerId) ?? null;
      try {
        if (await this.one(connection, watch, state, read, now)) told += 1;
      } catch (error) {
        this.logger.warn({
          message: 'A tracked mail watch could not be read',
          connectionId: connection.id,
          triggerId: watch.triggerId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return told;
  }

  private async one(
    connection: GmailConnectionEntity,
    watch: TrackedWatch,
    state: MailWatchState | null,
    read: MailWatchRead,
    now: Date,
  ): Promise<boolean> {
    const catchUp = needsCatchUp(state, { from: read.from, restarted: read.arrived === null });
    const mail = catchUp
      ? await this.window(connection, watch, now)
      : await this.arrived(connection, watch, read.arrived, now);
    const before = state?.items ?? [];
    const { seen, changes } = trackedRead(before, mail, watch.track);
    if (seen.length === 0 && state?.historyId === read.to) return false;
    const next: MailWatchState = {
      triggerId: watch.triggerId,
      organizationId: connection.organizationId,
      historyId: read.to,
      items: toldItems(before, seen),
      version: state?.version ?? 0,
    };
    if (!(await this.states.write(next)) || changes.length === 0) return false;
    const payload = toGmailTrackDelivery(
      connection,
      watch,
      catchUp,
      changes,
      mail,
      TRACK_CHANGES_LISTED_MAX,
    );
    try {
      await this.commandBus.execute(
        new ReceiveInboundDeliveryCommand({
          source: 'gmail',
          deliveryId: `${connection.id}:track:${watch.triggerId}:${payload.changeId}`,
          eventName: GMAIL_TRACK_DELIVERY_EVENT,
          payload,
          payloadDigest: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
        }),
      );
    } catch (error) {
      // What was claimed was never told: back as it was, at the version just written.
      await this.states
        .write({ ...next, historyId: null, items: before, version: next.version + 1 })
        .catch(() => false);
      throw error;
    }
    return true;
  }

  /** A catch-up: the watch's query over its window, newest first, at most `TRACK_CATCH_UP_MAX`, a few at a time. */
  private async window(
    connection: GmailConnectionEntity,
    watch: TrackedWatch,
    now: Date,
  ): Promise<GmailMessageSummary[]> {
    const query = catchUpQuery(watch.query, watch.track.reconcileDays);
    return this.gmail.call(connection, async (provider, grant) => {
      const found: GmailMessageSummary[] = [];
      let pageToken: string | null = null;
      do {
        const page = await provider.search(grant, {
          query,
          maxResults: Math.min(TRACK_CATCH_UP_PAGE, TRACK_CATCH_UP_MAX - found.length),
          pageToken,
          includeSpamTrash: false,
        });
        found.push(...page.messages);
        pageToken = page.nextPageToken;
      } while (pageToken && found.length < TRACK_CATCH_UP_MAX);
      return found.filter((mail) => isWithinCatchUp(mail.date, now, watch.track.reconcileDays));
    });
  }

  /** What arrived since the account's mark that the watch's query (or the inbox) takes. */
  private async arrived(
    connection: GmailConnectionEntity,
    watch: TrackedWatch,
    arrived: MailWatchRead['arrived'],
    now: Date,
  ): Promise<GmailMessageSummary[]> {
    if (!arrived || arrived.messageIds.length === 0) return [];
    return this.gmail.call(connection, async (provider, grant) => {
      const ids = watch.query
        ? await provider.matchingIds(grant, watchedQuery(watch.query), arrived.messageIds)
        : arrived.inboxIds;
      if (ids.length === 0) return [];
      const summaries = await provider.readSummaries(grant, ids);
      return summaries.filter((summary) => isNewArrival(summary.date, now));
    });
  }
}
