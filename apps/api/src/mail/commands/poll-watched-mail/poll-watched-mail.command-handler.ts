import { createHash } from 'node:crypto';
import { Inject, Logger } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { WatchedSubjectsPort } from '../../../inbound-events/application/watched-subjects.port';
import { ReceiveInboundDeliveryCommand } from '../../../inbound-events/commands/receive-inbound-delivery/receive-inbound-delivery.command';
import type { WatchedSubject } from '../../../inbound-events/domain/watched-subject.types';
import { WATCHED_SUBJECTS } from '../../../inbound-events/inbound-events.di-tokens';
import { MailTrackResolver } from '../../application/mail-track.resolver';
import { MailWatchResolver } from '../../application/mail-watch.resolver';
import { watchedMailUnreadableLog } from '../../application/watched-mail-log.factory';
import type { GmailConnectionRepositoryPort } from '../../database/gmail-connection.repository.port';
import type { GmailConnectionEntity } from '../../domain/gmail-connection.entity';
import { watchedConnections, watchFailureOf } from '../../domain/mail-watch.policy';
import { GMAIL_DELIVERY_EVENT } from '../../infrastructure/gmail-event-normalizer.util';
import { GMAIL_CONNECTION_REPOSITORY } from '../../mail.di-tokens';
import { PollWatchedMailCommand } from './poll-watched-mail.command';

/**
 * Waking on new mail, the noticing half:
 * once a minute, for each account a live routine watches and only those,
 * read Gmail's history from the stored mark (`users.history.list`, two quota
 * units), run each watched query on what arrived, and hand the messages some
 * trigger takes to the inbound-events hub as one delivery, which stores one
 * event per account and message and fires the triggers. An account a
 * routine starts watching starts from now, and so does one watched again
 * after a pause or a reconnect: the mark of an account the poll does not
 * read is dropped. History Gmail no longer keeps starts again from now. A
 * tracked watch is read apart, after the mark (`MailTrackResolver`): it alone
 * catches up on a bounded window, as one wake. One account failing does not
 * stop the others. Each read, or its failure, is recorded once per account
 * (`gmail_watch_check`), so its routines can tell an empty mailbox from one
 * nobody could read; nothing per message is kept.
 */
@CommandHandler(PollWatchedMailCommand)
export class PollWatchedMailCommandHandler
  implements ICommandHandler<PollWatchedMailCommand, number>
{
  private readonly logger = new Logger(PollWatchedMailCommandHandler.name);

  constructor(
    @Inject(WATCHED_SUBJECTS) private readonly subjects: WatchedSubjectsPort,
    private readonly commandBus: CommandBus,
    private readonly watch: MailWatchResolver,
    private readonly track: MailTrackResolver,
    @Inject(GMAIL_CONNECTION_REPOSITORY)
    private readonly connections: GmailConnectionRepositoryPort,
  ) {}

  async execute(command: PollWatchedMailCommand): Promise<number> {
    const watched = await this.subjects.findWatchedSubjects('gmail');
    const connections =
      watched.length > 0
        ? await this.connections.findManyForSystem(watched.map((subject) => subject.subjectRef))
        : [];
    const read = watchedConnections(connections, watched);
    // A mark this poll does not move goes stale: one kept through a pause, a
    // deleted routine or a revoked grant would hand over that gap's mail as new.
    // Its bound: when a tick runs past the next and a routine is resumed between
    // one poll's read of the watched list and this drop, that poll drops a mark
    // the other just set, and the account starts again from now: under a
    // minute of mail wakes nothing, never old mail as new.
    await this.connections.forgetHistoryExcept(read.map(({ connection }) => connection.id));
    // Each account is its own quota and mark, read side by side; a trigger reads only its workspace's.
    const polled = await Promise.all(
      read.map(async ({ connection, subject }) => {
        try {
          return await this.poll(connection, subject, command.now);
        } catch (error) {
          this.logger.warn(
            watchedMailUnreadableLog({
              connectionId: connection.id,
              error: error instanceof Error ? error.message : String(error),
            }),
          );
          // Best effort: the next minute's read records the account again.
          await this.connections
            .recordWatchFailure(connection.id, command.now, watchFailureOf(error))
            .catch(() => undefined);
          return 0;
        }
      }),
    );
    return polled.reduce((sum, count) => sum + count, 0);
  }

  private async poll(
    connection: GmailConnectionEntity,
    subject: WatchedSubject,
    now: Date,
  ): Promise<number> {
    const read = await this.watch.read(connection, subject.filters, now);
    if (read.delivery) {
      await this.commandBus.execute(
        new ReceiveInboundDeliveryCommand({
          source: 'gmail',
          // One read, mark to mark: an overlap is its own delivery; a message still wakes once.
          deliveryId: `${connection.id}:${read.from}:${read.to}`,
          eventName: GMAIL_DELIVERY_EVENT,
          payload: read.delivery,
          payloadDigest: createHash('sha256').update(JSON.stringify(read.delivery)).digest('hex'),
        }),
      );
    }
    // Only from the mark it read: a read that overlapped another moves nothing.
    if (read.to !== read.from) await this.connections.markHistory(connection, read.to);
    await this.connections.recordWatchRead(connection.id, now, read.historyReset);
    const tracked = await this.track.track(connection, subject.tracked, read, now);
    // A tracked watch that could not read its mail leaves the account failing, not checked.
    if (tracked.failure) {
      await this.connections.recordWatchFailure(
        connection.id,
        now,
        watchFailureOf(tracked.failure),
      );
    }
    return (read.delivery?.messages.length ?? 0) + tracked.told;
  }
}
