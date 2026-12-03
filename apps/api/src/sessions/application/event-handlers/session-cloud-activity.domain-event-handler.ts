import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SessionCloudActivityDomainEvent } from '../../domain/events/session-cloud-activity.domain-event';
import { SESSION_INTERACTION } from '../../sessions.di-tokens';
import type { SessionInteractionPort } from '../session-interaction.port';

/**
 * Turns an outbox-staged cloud chat write into a `session.interacted` entry on
 * the session log so its 30-minute idle timer resets reliably on retry without
 * risking duplicate replies.
 */
@Injectable()
export class SessionCloudActivityDomainEventHandler {
  constructor(
    @Inject(SESSION_INTERACTION)
    private readonly interaction: SessionInteractionPort,
  ) {}

  @OnEvent(SessionCloudActivityDomainEvent.name, { suppressErrors: false })
  async handle(
    event: Pick<SessionCloudActivityDomainEvent, 'aggregateId' | 'source' | 'activityId'>,
  ): Promise<void> {
    await this.interaction.recordCloudActivity(event.aggregateId, event.source, event.activityId);
  }
}
