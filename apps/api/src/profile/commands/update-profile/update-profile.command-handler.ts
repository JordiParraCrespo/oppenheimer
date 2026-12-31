import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { SessionCachePort } from '../../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../../auth/auth.di-tokens';
import type { UserRepositoryPort } from '../../../users/database/user.repository.port';
import { USER_REPOSITORY } from '../../../users/user.di-tokens';
import { ProfileNotFoundError } from '../../infrastructure/profile-error.util';
import { UpdateProfileCommand } from './update-profile.command';

/**
 * A username is unique across accounts. The unique constraint is the rule,
 * and the repository reports a violation as `USER_002`.
 */
@CommandHandler(UpdateProfileCommand)
export class UpdateProfileCommandHandler
  implements ICommandHandler<UpdateProfileCommand, AggregateID>
{
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepositoryPort,
    @Inject(SESSION_CACHE)
    private readonly sessionCache: SessionCachePort,
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateProfileCommand): Promise<AggregateID> {
    const edited = await this.userRepository.edit(command.userId, (account) =>
      account.updateProfile(
        {
          firstName: command.firstName,
          lastName: command.lastName,
          phone: command.phone,
          jobTitle: command.jobTitle,
          username: command.username,
        },
        this.clock.now().toDate(),
      ),
    );
    const user = requireFound(edited, ProfileNotFoundError);
    await this.sessionCache.refreshUser(user.id);
    return user.id;
  }
}
