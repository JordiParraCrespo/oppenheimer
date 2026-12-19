import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SubscriptionChangedDomainEvent } from '../../../subscriptions/domain/events/subscription-changed.domain-event';
import { WORKSPACE_EVENT_BUS } from '../../workspace-events.di-tokens';
import type { WorkspaceEventBusPort } from '../workspace-event-bus.port';

/**
 * A plan was added, changed or removed (in the console, by `opp` or MCP):
 * tell the workspace's consoles, so an open Subscriptions page shows it.
 */
@Injectable()
export class SubscriptionChangesDomainEventHandler {
  constructor(
    @Inject(WORKSPACE_EVENT_BUS)
    private readonly bus: WorkspaceEventBusPort,
  ) {}

  @OnEvent(SubscriptionChangedDomainEvent.name)
  async handle(
    event: Pick<SubscriptionChangedDomainEvent, 'organizationId' | 'subscriptionId'>,
  ): Promise<void> {
    await this.bus.publish(
      { organizationId: event.organizationId },
      { type: 'subscription.changed', id: event.subscriptionId },
    );
  }
}
