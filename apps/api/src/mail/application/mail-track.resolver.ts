import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { loggedError } from '@oppenheimer/backend-core';
import { ReceiveInboundDeliveryCommand } from '../../inbound-events/commands/receive-inbound-delivery/receive-inbound-delivery.command';
import type { TrackedWatch } from '../../inbound-events/domain/watched-subject.types';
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
import type { MailWatchState, PendingDelivery } from '../domain/mail-track.types';
import { isNewArrival, watchedQuery } from '../domain/mail-watch.policy';
import {
  GMAIL_TRACK_DELIVERY_EVENT,
  toGmailTrackDelivery,
} from '../infrastructure/gmail-event-normalizer.util';
import type { GmailMessageSummary } from '../infrastructure/gmail-provider.port';
import { MAIL_WATCH_STATE_REPOSITORY } from '../mail.di-tokens';
import { GmailCallResolver } from './gmail-call.resolver';
import type { MailWatchRead } from './mail-watch.resolver';
import { trackedMailUnreadableLog } from './watched-mail-log.factory';

/**
 * The tracked watches of one account, after its history was read: each
 * reads what arrived for it, or, on a first watch, a re-enable or a gap in
 * its own reads, the last few days of its query once (a bounded catch-up,
 * after the account's mark was taken, so nothing falls between the two and
 * an overlap is quiet), works out which items changed against what it last
 * told, and hands those to the hub as one delivery for its trigger alone.
 * Its ledger is claimed first, at the version it was read at, holding the
 * delivery it owes, and only the poll that moved it delivers: of two polls
 * that overlap, the one that lost tells nothing, however its read differed.
 * A delivery not handed over (a failure, a process that died) stays owed in
 * the ledger, and the next poll hands it over before anything else; the hub
 * stores one delivery id once, so a repeat wakes nothing twice. One watch
 * failing does not stop the others.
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

  /**
   * Answers how many watches had something to tell, and the first failure
   * among them, if any: the account's health says a watch could not read its
   * mail even though the others went on.
   */
  async track(
    connection: GmailConnectionEntity,
    watches: readonly TrackedWatch[],
    read: MailWatchRead,
    now: Date,
  ): Promise<{ told: number; failure: unknown }> {
    if (watches.length === 0) return { told: 0, failure: null };
    const stored = await this.states.findMany(watches.map((watch) => watch.triggerId));
    let told = 0;
    let failure: unknown = null;
    // One after another: they share the account's quota.
    for (const watch of watches) {
      const state = stored.find((each) => each.triggerId === watch.triggerId) ?? null;
      try {
        if (await this.one(connection, watch, state, read, now)) told += 1;
      } catch (error) {
        this.logger.warn(
          trackedMailUnreadableLog({
            connectionId: connection.id,
            triggerId: watch.triggerId,
            error: loggedError(error),
          }),
        );
        failure ??= error;
      }
    }
    return { told, failure };
  }

  private async one(
    connection: GmailConnectionEntity,
    watch: TrackedWatch,
    state: MailWatchState | null,
    read: MailWatchRead,
    now: Date,
  ): Promise<boolean> {
    // A change a poll claimed and never handed over goes first, and alone:
    // its own read moves no mark, so the next poll catches up from there.
    if (state?.pending) {
      await this.deliver(state.pending);
      await this.states.write({ ...state, pending: null });
      return true;
    }
    const catchUp = needsCatchUp(state, { from: read.from, restarted: read.arrived === null });
    const mail = catchUp
      ? await this.window(connection, watch, now)
      : await this.arrived(connection, watch, read.arrived, now);
    const before = state?.items ?? [];
    const { seen, changes } = trackedRead(before, mail, watch.track);
    if (seen.length === 0 && state?.historyId === read.to) return false;
    const payload =
      changes.length > 0
        ? toGmailTrackDelivery(connection, watch, catchUp, changes, mail, TRACK_CHANGES_LISTED_MAX)
        : null;
    const next: MailWatchState = {
      triggerId: watch.triggerId,
      organizationId: connection.organizationId,
      historyId: read.to,
      items: toldItems(before, seen),
      pending: payload
        ? { deliveryId: `${connection.id}:track:${watch.triggerId}:${payload.changeId}`, payload }
        : null,
      version: state?.version ?? 0,
    };
    // Claimed with what it owes: of two polls that read this version, only the
    // one that moved it tells anything, and what it owes outlives a failure.
    if (!(await this.states.write(next)) || !next.pending) return false;
    await this.deliver(next.pending);
    // Lost to another poll's write, it stays owed and is handed over again, stored once.
    await this.states.write({ ...next, pending: null, version: next.version + 1 });
    return true;
  }

  private async deliver(pending: PendingDelivery): Promise<void> {
    await this.commandBus.execute(
      new ReceiveInboundDeliveryCommand({
        source: 'gmail',
        deliveryId: pending.deliveryId,
        eventName: GMAIL_TRACK_DELIVERY_EVENT,
        payload: pending.payload,
        payloadDigest: createHash('sha256').update(JSON.stringify(pending.payload)).digest('hex'),
      }),
    );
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
