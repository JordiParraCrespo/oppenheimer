import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SessionIdleCheckScheduledDomainEvent } from '../../domain/events/session-idle-check-scheduled.domain-event';
import { idleCheckDueAt } from '../../domain/session-unattended.policy';
import { SESSION_IDLE_CHECKS, SESSION_UNATTENDED_AFTER_MINUTES } from '../../sessions.di-tokens';
import type { SessionIdleChecksPort } from '../session-idle-checks.port';

/**
 * Stages a durable unattended check whenever a live session enters or
 * advances a quiet period, due once the deployment's threshold has passed.
 * Rethrows on failure so the outbox retries.
 */
@Injectable()
export class SessionIdleCheckScheduledDomainEventHandler {
  constructor(
    @Inject(SESSION_IDLE_CHECKS)
    private readonly checks: SessionIdleChecksPort,
    @Inject(SESSION_UNATTENDED_AFTER_MINUTES)
    private readonly unattendedAfterMinutes: number,
  ) {}

  @OnEvent(SessionIdleCheckScheduledDomainEvent.name, { suppressErrors: false })
  async handle(
    event: Pick<
      SessionIdleCheckScheduledDomainEvent,
      'aggregateId' | 'organizationId' | 'activitySeq' | 'quietSince' | 'metadata'
    >,
  ): Promise<void> {
    const since = new Date(event.quietSince);
    if (Number.isNaN(since.getTime())) return;
    const due = idleCheckDueAt(since, this.unattendedAfterMinutes, event.activitySeq);
    await this.checks.schedule(
      {
        sessionId: event.aggregateId,
        organizationId: event.organizationId,
        activitySeq: event.activitySeq,
      },
      due.at,
      event.metadata.correlationId ?? null,
    );
  }
}
