import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SessionIdleCheckScheduledDomainEvent } from '../../domain/events/session-idle-check-scheduled.domain-event';
import { SESSION_IDLE_CHECKS } from '../../sessions.di-tokens';
import type { SessionIdleChecksPort } from '../session-idle-checks.port';

/**
 * Stages a durable 30-minute unattended check whenever a live session enters
 * or advances a quiet period. Rethrows on failure so the outbox retries.
 */
@Injectable()
export class SessionIdleCheckScheduledDomainEventHandler {
  constructor(
    @Inject(SESSION_IDLE_CHECKS)
    private readonly checks: SessionIdleChecksPort,
  ) {}

  @OnEvent(SessionIdleCheckScheduledDomainEvent.name, { suppressErrors: false })
  async handle(
    event: Pick<
      SessionIdleCheckScheduledDomainEvent,
      'aggregateId' | 'organizationId' | 'activitySeq' | 'dueAt' | 'metadata'
    >,
  ): Promise<void> {
    const at = new Date(event.dueAt);
    if (Number.isNaN(at.getTime())) return;
    await this.checks.schedule(
      {
        sessionId: event.aggregateId,
        organizationId: event.organizationId,
        activitySeq: event.activitySeq,
      },
      at,
      event.metadata.correlationId ?? null,
    );
  }
}
