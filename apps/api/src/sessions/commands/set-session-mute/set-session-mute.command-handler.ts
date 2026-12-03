import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { SessionLoaderResolver } from '../../application/session-loader.resolver';
import type { SessionMuteRepositoryPort } from '../../database/session-mute.repository.port';
import { SessionMuteChangedDomainEvent } from '../../domain/events/session-mute-changed.domain-event';
import type { SessionCommandResult } from '../../domain/session-command.types';
import { SESSION_MUTE_REPOSITORY } from '../../sessions.di-tokens';
import { SetSessionMuteCommand } from './set-session-mute.command';

/**
 * The caller mutes a session, or unmutes it. The mute is the person's, not the
 * session's: nothing goes in the session's log and nothing on its host hears
 * of it. A closed session takes it too, as it takes a visibility change.
 * Asking for what already holds writes nothing.
 */
@CommandHandler(SetSessionMuteCommand)
export class SetSessionMuteCommandHandler
  implements ICommandHandler<SetSessionMuteCommand, SessionCommandResult>
{
  constructor(
    private readonly loader: SessionLoaderResolver,
    @Inject(SESSION_MUTE_REPOSITORY)
    private readonly mutes: SessionMuteRepositoryPort,
  ) {}

  async execute(command: SetSessionMuteCommand): Promise<SessionCommandResult> {
    const session = await this.loader.find(command.scope, command.sessionId);
    const userId = command.scope.userId;
    await this.mutes.set(
      { userId, organizationId: session.organizationId, sessionId: session.id },
      command.muted,
      new SessionMuteChangedDomainEvent({
        aggregateId: session.id,
        organizationId: session.organizationId,
        userId,
        muted: command.muted,
        reason: `${command.muted ? 'muted' : 'unmuted'} session ${session.slug}`,
      }),
    );
    return { sessionId: session.id, hints: [] };
  }
}
