import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { SessionReaderPort } from '../../database/session.repository.port';
import type { ProfileAuthPort } from '../../infrastructure/profile-auth.port';
import {
  ProfileCannotRevokeCurrentSessionError,
  ProfileSessionNotFoundError,
} from '../../infrastructure/profile-error.util';
import { PROFILE_AUTH, SESSION_READER } from '../../profile.di-tokens';
import { RevokeSessionCommand } from './revoke-session.command';

/**
 * Someone else's session is reported as **not found** rather than forbidden, so
 * the endpoint cannot be used to confirm that a session id exists — the same
 * reasoning as the api-tokens module's ownership check.
 */
@CommandHandler(RevokeSessionCommand)
export class RevokeSessionCommandHandler implements ICommandHandler<RevokeSessionCommand, void> {
  constructor(
    @Inject(SESSION_READER)
    private readonly sessions: SessionReaderPort,
    @Inject(PROFILE_AUTH)
    private readonly profileAuth: ProfileAuthPort,
  ) {}

  async execute(command: RevokeSessionCommand): Promise<void> {
    if (command.currentSessionId && command.sessionId === command.currentSessionId) {
      throw new ProfileCannotRevokeCurrentSessionError({
        detail: 'Use sign-out to end the session you are currently using.',
      });
    }

    const found = await this.sessions.findOneById(command.sessionId);
    const session = requireFound(found, ProfileSessionNotFoundError);
    if (session.userId !== command.userId) {
      throw new ProfileSessionNotFoundError();
    }

    await this.profileAuth.revokeSession(command.headers, session.token);
  }
}
