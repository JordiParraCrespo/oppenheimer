import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import { SessionUnattendedDomainEvent } from '../../domain/events/session-unattended.domain-event';
import { WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import { CheckSessionIdleCommand } from './check-session-idle.command';

/**
 * Checks whether a live session is still quiet at the exact activity epoch
 * that scheduled this check, and if it has crossed the 30-minute unattended
 * threshold, raises `SessionUnattendedDomainEvent` so connected consoles (and
 * any future notification channels) hear immediately.
 */
@CommandHandler(CheckSessionIdleCommand)
export class CheckSessionIdleCommandHandler
  implements ICommandHandler<CheckSessionIdleCommand, boolean>
{
  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    private readonly events: EventEmitter2,
  ) {}

  async execute(command: CheckSessionIdleCommand): Promise<boolean> {
    const found = await this.sessions.findOneByIdForMachine(command.sessionId);
    if (found.isNone()) return false;
    const session = found.unwrap();
    if (session.organizationId !== command.organizationId) return false;
    if (session.lastActivitySeq !== command.activitySeq) return false;

    const unattended = session.unattended(new Date());
    if (!unattended) return false;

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
