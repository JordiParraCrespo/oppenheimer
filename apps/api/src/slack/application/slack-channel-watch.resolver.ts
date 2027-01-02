import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { slackSubjectRef } from '@oppenheimer/shared/automations';
import type { WatchedSubjectsPort } from '../../inbound-events/application/watched-subjects.port';
import { ReceiveInboundDeliveryCommand } from '../../inbound-events/commands/receive-inbound-delivery/receive-inbound-delivery.command';
import { WATCHED_SUBJECTS } from '../../inbound-events/inbound-events.di-tokens';
import type { SlackAccountRepositoryPort } from '../database/slack-account.repository.port';
import type { SlackAccountEntity } from '../domain/slack-account.entity';
import {
  slackAppGone,
  slackChannelLeft,
  slackWatchedMessage,
} from '../domain/slack-channel-watch.policy';
import type { SlackEvent } from '../domain/slack-inbound.policy';
import {
  SLACK_DELIVERY_EVENT,
  toSlackDelivery,
} from '../infrastructure/slack-event-normalizer.util';
import { SLACK_ACCOUNT_REPOSITORY } from '../slack.di-tokens';

/** The most characters of Slack's event id a delivery is named by: after the app's id, it fits the column. */
const EVENT_ID_MAX = 64;

/**
 * A new message in a channel (`slackWatchedMessage`), handed to the
 * inbound-events hub when a live routine of the app's bot watches that
 * channel, and kept nowhere when none does. The hub refuses it twice by
 * Slack's event id and by the message itself (its digest), so a retry Slack
 * sends because the first answer was slow fires nothing again. The app taken
 * out of a watched channel, or the channel archived or deleted, says so, and
 * the routines watching it are paused with the reason; the app uninstalled or
 * its token revoked reads `revoked`, which pauses every routine on its channels.
 */
@Injectable()
export class SlackChannelWatchResolver {
  constructor(
    private readonly commandBus: CommandBus,
    @Inject(WATCHED_SUBJECTS) private readonly subjects: WatchedSubjectsPort,
    @Inject(SLACK_ACCOUNT_REPOSITORY) private readonly accounts: SlackAccountRepositoryPort,
  ) {}

  async handOver(
    account: SlackAccountEntity,
    event: SlackEvent,
    eventId: unknown,
    correlationId: string | undefined,
    now: Date,
  ): Promise<void> {
    if (slackAppGone(account, event)) {
      // Recorded as a refused token is: the app reads `revoked`, and its routines pause.
      if (account.isConnected) {
        account.revoke('Slack says the app was uninstalled or its token revoked', now);
        await this.accounts.saveStatus(account);
      }
      return;
    }
    const left = slackChannelLeft(event);
    if (left) {
      if (!(await this.watched(account, left))) return;
      account.leftChannel(left);
      await this.accounts.publish(account.domainEvents);
      account.clearEvents();
      return;
    }
    const message = account.isConnected ? slackWatchedMessage(account, event) : null;
    if (!message || !(await this.watched(account, message.channel))) return;
    const subjectRef = slackSubjectRef(account.id, message.channel);
    const identity = `${subjectRef}:${message.ts}`;
    await this.commandBus.execute(
      new ReceiveInboundDeliveryCommand({
        source: 'slack',
        // Slack's event id, within this app: the hub's delivery ids are unique across every app's,
        // and the column holds 128 characters.
        deliveryId:
          typeof eventId === 'string' && eventId
            ? `${account.id}:${eventId.slice(0, EVENT_ID_MAX)}`
            : identity,
        eventName: SLACK_DELIVERY_EVENT,
        payload: { ...toSlackDelivery(account, message) },
        // The message, not the bytes: a retry is signed anew, and is still this message.
        payloadDigest: createHash('sha256').update(identity).digest('hex'),
        metadata: { correlationId },
      }),
    );
  }

  private async watched(account: SlackAccountEntity, channel: string): Promise<boolean> {
    const watching = await this.subjects.findWatchedSubjects('slack', {
      organizationId: account.organizationId,
      subjectRef: slackSubjectRef(account.id, channel),
    });
    return watching.length > 0;
  }
}
