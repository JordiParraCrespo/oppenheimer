import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SessionUnattendedDomainEvent } from '../../../sessions/domain/events/session-unattended.domain-event';
import { SessionUpdatedDomainEvent } from '../../../sessions/domain/events/session-updated.domain-event';
import { WORKSPACE_EVENT_BUS } from '../../workspace-events.di-tokens';
import type { WorkspaceEventBusPort } from '../workspace-event-bus.port';

/**
 * A session's row moved, or crossed its 30-minute unattended threshold: tell
 * its workspace's console so open tabs refresh right on time.
 */
@Injectable()
export class SessionChangesDomainEventHandler {
  constructor(
    @Inject(WORKSPACE_EVENT_BUS)
    private readonly bus: WorkspaceEventBusPort,
  ) {}

  @OnEvent(SessionUpdatedDomainEvent.name)
  @OnEvent(SessionUnattendedDomainEvent.name, { suppressErrors: false })
  async handle(
    event: Pick<
      SessionUpdatedDomainEvent | SessionUnattendedDomainEvent,
      'aggregateId' | 'organizationId'
    >,
  ) {
    await this.bus.publish(
      { organizationId: event.organizationId },
      { type: 'session.changed', id: event.aggregateId },
    );
  }
}
