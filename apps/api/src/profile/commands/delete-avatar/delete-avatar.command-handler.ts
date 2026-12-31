import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { SessionCachePort } from '../../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../../auth/auth.di-tokens';
import type { UserRepositoryPort } from '../../../users/database/user.repository.port';
import { USER_REPOSITORY } from '../../../users/user.di-tokens';
import type { AvatarStoragePort } from '../../infrastructure/avatar-storage.port';
import { ProfileNotFoundError } from '../../infrastructure/profile-error.util';
import { AVATAR_STORAGE } from '../../profile.di-tokens';
import { DeleteAvatarCommand } from './delete-avatar.command';

/**
 * Clears the caller's avatar, falling the UI back to their initials.
 *
 * The profile is saved before the object is removed, so a storage failure
 * cannot leave a profile pointing at a deleted file. Clearing an avatar that is
 * already absent succeeds — the caller asked for a state, not for an event.
 */
@CommandHandler(DeleteAvatarCommand)
export class DeleteAvatarCommandHandler
  implements ICommandHandler<DeleteAvatarCommand, AggregateID>
{
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepositoryPort,
    @Inject(AVATAR_STORAGE)
    private readonly avatars: AvatarStoragePort,
    @Inject(SESSION_CACHE)
    private readonly sessionCache: SessionCachePort,
    private readonly clock: Clock,
  ) {}

  async execute(command: DeleteAvatarCommand): Promise<AggregateID> {
    let previousKey = null as string | null;
    const edited = await this.userRepository.edit(command.userId, (account) => {
      previousKey = account.avatarUrl;
      account.updateProfile({ avatarUrl: null }, this.clock.now().toDate());
    });
    const user = requireFound(edited, ProfileNotFoundError);
    await this.sessionCache.refreshUser(user.id);
    await this.avatars.remove(previousKey);

    return user.id;
  }
}
