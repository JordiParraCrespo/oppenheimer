import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { SessionCachePort } from '../../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../../auth/auth.di-tokens';
import type { AccountChangePort } from '../../application/account-change.port';
import { UserNotFoundError } from '../../application/user-errors.factory';
import type { UserRepositoryPort } from '../../database/user.repository.port';
import { ACCOUNT_CHANGE, USER_REPOSITORY } from '../../user.di-tokens';
import { UpdateUserCommand } from './update-user.command';

/**
 * Better Auth caches each session with a copy of its user, and the session
 * path reads that copy — `isActive` included — so the copies are refreshed
 * once the row is written. A deactivation therefore refuses the account's
 * cookie on its very next request; the outbox then revokes the sessions
 * themselves (`UserDeactivatedDomainEventHandler`).
 */
@CommandHandler(UpdateUserCommand)
export class UpdateUserCommandHandler implements ICommandHandler<UpdateUserCommand, AggregateID> {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepositoryPort,
    @Inject(SESSION_CACHE)
    private readonly sessionCache: SessionCachePort,
    @Inject(ACCOUNT_CHANGE)
    private readonly accountChange: AccountChangePort,
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateUserCommand): Promise<AggregateID> {
    await this.accountChange.assertMayChange(command.actorId, command.userId);
    const found = await this.userRepository.edit(command.userId, (account) =>
      account.updateProfile(
        {
          firstName: command.firstName,
          lastName: command.lastName,
          isActive: command.isActive,
        },
        this.clock.now().toDate(),
      ),
    );
    const user = requireFound(found, UserNotFoundError);
    await this.sessionCache.refreshUser(user.id);
    return user.id;
  }
}
