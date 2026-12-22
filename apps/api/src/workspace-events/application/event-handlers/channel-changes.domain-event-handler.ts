import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { GmailConnectionChangedDomainEvent } from '../../../mail/domain/events/gmail-connection-changed.domain-event';
import { WhatsappConnectionChangedDomainEvent } from '../../../whatsapp/domain/events/whatsapp-connection-changed.domain-event';
import { WORKSPACE_EVENT_BUS } from '../../workspace-events.di-tokens';
import type { WorkspaceEventBusPort } from '../workspace-event-bus.port';

/**
 * A person's WhatsApp number or Gmail account was lost or came back: tell
 * that person's consoles, and nobody else's, whose Inbox lists the lost ones.
 */
@Injectable()
export class ChannelChangesDomainEventHandler {
  constructor(
    @Inject(WORKSPACE_EVENT_BUS)
    private readonly bus: WorkspaceEventBusPort,
  ) {}

  @OnEvent(WhatsappConnectionChangedDomainEvent.name)
  async onWhatsapp(
    event: Pick<WhatsappConnectionChangedDomainEvent, 'aggregateId' | 'userId'>,
  ): Promise<void> {
    await this.bus.publish(
      { userId: event.userId },
      { type: 'whatsappAccount.changed', id: event.aggregateId },
    );
  }

  @OnEvent(GmailConnectionChangedDomainEvent.name)
  async onGmail(
    event: Pick<GmailConnectionChangedDomainEvent, 'aggregateId' | 'userId'>,
  ): Promise<void> {
    await this.bus.publish(
      { userId: event.userId },
      { type: 'gmailConnection.changed', id: event.aggregateId },
    );
  }
}
