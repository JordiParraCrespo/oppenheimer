import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { SessionIdleChecksPort } from '../../application/session-idle-checks.port';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import { SessionUnattendedDomainEvent } from '../../domain/events/session-unattended.domain-event';
import { sessionIdleCheckAt } from '../../domain/session-unattended.policy';
import {
  SESSION_IDLE_CHECKS,
  SESSION_UNATTENDED_AFTER_MINUTES,
  WORK_SESSION_REPOSITORY,
} from '../../sessions.di-tokens';
import { CheckSessionIdleCommand } from './check-session-idle.command';

/** Extra buffer when rescheduling after DB-ahead-of-worker clock skew. */
const CLOCK_SKEW_BUFFER_MS = 1_000;
/**
 * The most a gap before `due` can be and still be read as clock skew. A wider
 * one is a check staged under a lower threshold, which is rescheduled for the
 * current one's due time, not past it.
 */
const MAX_CLOCK_SKEW_MS = 60_000;

/**
 * Checks whether a live session is still quiet at the exact activity epoch
 * that scheduled this check, and if it has crossed the deployment's unattended
 * threshold (read when the check runs, so a check staged under another setting
 * is judged by the current one), raises `SessionUnattendedDomainEvent` so connected consoles (and
 * any future notification channels) hear immediately. If Postgres's clock
 * claimed the outbox row slightly ahead of this worker's clock, reschedules
 * past the skew rather than silently dropping the notification.
 */
@CommandHandler(CheckSessionIdleCommand)
export class CheckSessionIdleCommandHandler
  implements ICommandHandler<CheckSessionIdleCommand, boolean>
{
  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    @Inject(SESSION_IDLE_CHECKS)
    private readonly idleChecks: SessionIdleChecksPort,
    private readonly events: EventEmitter2,
    @Inject(SESSION_UNATTENDED_AFTER_MINUTES)
    private readonly unattendedAfterMinutes: number,
  ) {}

  async execute(command: CheckSessionIdleCommand): Promise<boolean> {
    const found = await this.sessions.findOneByIdForMachine(command.sessionId);
    if (found.isNone()) return false;
    const session = found.unwrap();
    if (session.organizationId !== command.organizationId) return false;
    if (session.lastActivitySeq !== command.activitySeq) return false;

    const now = new Date();
    const unattended = session.unattended(this.unattendedAfterMinutes, now);
    if (!unattended) {
      const due = sessionIdleCheckAt(session.fold, this.unattendedAfterMinutes, now);
      if (due && due.activitySeq === command.activitySeq && due.at.getTime() > now.getTime()) {
        const remainingMs = due.at.getTime() - now.getTime();
        // Within the skew window, add remainingMs on top of due.at so Postgres won't re-claim before
        // this worker's clock also passes due.at.
        const skewMs = remainingMs <= MAX_CLOCK_SKEW_MS ? remainingMs : 0;
        const retryAt = new Date(
          due.at.getTime() + Math.max(skewMs, CLOCK_SKEW_BUFFER_MS) + CLOCK_SKEW_BUFFER_MS,
        );
        await this.idleChecks.schedule(
          {
            sessionId: session.id,
            organizationId: session.organizationId,
            activitySeq: command.activitySeq,
          },
          retryAt,
          command.metadata.correlationId,
        );
      }
      return false;
    }

    await this.events.emitAsync(
      SessionUnattendedDomainEvent.name,
      new SessionUnattendedDomainEvent({
        aggregateId: session.id,
        organizationId: session.organizationId,
        key: unattended.key,
        since: unattended.since.toISOString(),
        reason: `session ${session.slug} has been quiet since ${unattended.since.toISOString()}`,
      }),
    );
    return true;
  }
}
