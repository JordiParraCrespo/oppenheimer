import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { idleCheckDueAt } from '../../domain/activity/session-unattended.policy';
import { SessionIdleCheckScheduledDomainEvent } from '../../domain/events/session-idle-check-scheduled.domain-event';
import { SESSION_IDLE_CHECKS, SESSION_UNATTENDED_AFTER_MINUTES } from '../../sessions.di-tokens';
import type { SessionIdleChecksPort } from '../activity/session-idle-checks.port';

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
      'aggregateId' | 'organizationId' | 'activitySeq' | 'metadata'
    > &
      Partial<Pick<SessionIdleCheckScheduledDomainEvent, 'quietSince' | 'dueAt'>>,
  ): Promise<void> {
    const at = this.dueAt(event);
    if (at === null) return;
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

  /**
   * From `quietSince` and the current setting; an event staged before
   * `quietSince` existed carries only `dueAt`, its due time under the old
   * threshold, which the check re-judges against the current one when it runs.
   */
  private dueAt(event: { activitySeq: number; quietSince?: string; dueAt?: string }): Date | null {
    if (event.quietSince !== undefined) {
      const since = new Date(event.quietSince);
      if (Number.isNaN(since.getTime())) return null;
      return idleCheckDueAt(since, this.unattendedAfterMinutes, event.activitySeq).at;
    }
    const legacy = new Date(event.dueAt ?? Number.NaN);
    return Number.isNaN(legacy.getTime()) ? null : legacy;
  }
}
