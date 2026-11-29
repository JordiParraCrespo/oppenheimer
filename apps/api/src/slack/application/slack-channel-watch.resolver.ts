import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { slackSubjectRef } from '@oppenheimer/shared/automations';
import type { WatchedSubject } from '../../automations/domain/automation-read.types';
import { FindWatchedSubjectsQuery } from '../../automations/queries/find-watched-subjects/find-watched-subjects.query';
import { ReceiveInboundDeliveryCommand } from '../../inbound-events/commands/receive-inbound-delivery/receive-inbound-delivery.command';
import type { SlackAccountEntity } from '../domain/slack-account.entity';
import { slackWatchedMessage } from '../domain/slack-channel-watch.policy';
import type { SlackEvent } from '../domain/slack-inbound.policy';
import {
  SLACK_DELIVERY_EVENT,
  toSlackDelivery,
} from '../infrastructure/slack-event-normalizer.util';

/**
 * A new message in a channel (`slackWatchedMessage`), handed to the
 * inbound-events hub when a live routine of the app's bot watches that
 * channel, and kept nowhere when none does. The hub refuses it twice by
 * Slack's event id and by the message itself (its digest), so a retry Slack
 * sends because the first answer was slow fires nothing again.
 */
@Injectable()
export class SlackChannelWatchResolver {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  async handOver(
    account: SlackAccountEntity,
    event: SlackEvent,
    eventId: unknown,
    correlationId: string | undefined,
  ): Promise<void> {
    const message = account.isConnected ? slackWatchedMessage(account, event) : null;
    if (!message) return;
    const subjectRef = slackSubjectRef(account.id, message.channel);
    const watching = await this.queryBus.execute<FindWatchedSubjectsQuery, WatchedSubject[]>(
      new FindWatchedSubjectsQuery({
        source: 'slack',
        only: { organizationId: account.organizationId, subjectRef },
      }),
    );
    if (watching.length === 0) return;
    const identity = `${subjectRef}:${message.ts}`;
    await this.commandBus.execute(
      new ReceiveInboundDeliveryCommand({
        source: 'slack',
        // Slack's event id, within this app: the hub's delivery ids are unique across every app's,
        // and the column holds 128 characters.
        deliveryId:
          typeof eventId === 'string' && eventId
            ? `${account.id}:${eventId.slice(0, 64)}`
            : identity,
        eventName: SLACK_DELIVERY_EVENT,
        payload: { ...toSlackDelivery(account, message) },
        // The message, not the bytes: a retry is signed anew, and is still this message.
        payloadDigest: createHash('sha256').update(identity).digest('hex'),
        metadata: { correlationId },
      }),
    );
  }
}
