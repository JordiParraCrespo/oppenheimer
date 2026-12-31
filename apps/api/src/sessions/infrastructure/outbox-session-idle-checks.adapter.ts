import { Injectable } from '@nestjs/common';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import type {
  SessionIdleCheck,
  SessionIdleChecksPort,
} from '../application/activity/session-idle-checks.port';
import type { SessionUnattendedDomainEvent } from '../domain/events/session-unattended.domain-event';

/** The job that checks whether a live session crossed the unattended threshold. */
export const CHECK_SESSION_IDLE_JOB = 'check-session-idle';

/**
 * Stages a `session-idle-checks` job on the outbox held until `at` so it
 * survives API restarts without losing the unattended reminder, and stages what
 * the check found, so a failed publish is delivered again.
 */
@Injectable()
export class OutboxSessionIdleChecksAdapter implements SessionIdleChecksPort {
  constructor(private readonly outbox: OutboxService) {}

  async schedule(check: SessionIdleCheck, at: Date, correlationId: string | null): Promise<void> {
    await this.outbox.transaction((manager) =>
      this.outbox.stageJob(manager, {
        queue: QUEUE_NAMES.SESSION_IDLE_CHECKS,
        jobName: CHECK_SESSION_IDLE_JOB,
        payload: { ...check },
        reason: `check idle session ${check.sessionId} at activity #${check.activitySeq}`,
        aggregateId: check.sessionId,
        correlationId,
        availableAt: at,
      }),
    );
  }

  async announce(event: SessionUnattendedDomainEvent): Promise<void> {
    await this.outbox.transaction((manager) => this.outbox.stageEvents(manager, [event]));
  }
}
