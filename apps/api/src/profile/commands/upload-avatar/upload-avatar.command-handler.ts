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
import { UploadAvatarCommand } from './upload-avatar.command';

/**
 * The new image is written under its own key (see `AvatarStorageAdapter.store`),
 * the profile is saved, and only then is the old object retired, so a failed
 * save never strands the profile on a deleted file. Cleanup itself is
 * best-effort — an orphaned object costs storage, a failed request costs the
 * user their picture.
 */
@CommandHandler(UploadAvatarCommand)
export class UploadAvatarCommandHandler
  implements ICommandHandler<UploadAvatarCommand, AggregateID>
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

  async execute(command: UploadAvatarCommand): Promise<AggregateID> {
    // Asked before anything is stored; the edit below reads the account again.
    requireFound(await this.userRepository.findOneById(command.userId), ProfileNotFoundError);

    const key = await this.avatars.store(
      command.userId,
      command.buffer,
      command.mimeType,
      command.size,
    );

    // Read under the edit's lock, so two uploads retire one image each.
    let previousKey = null as string | null;
    const edited = await this.userRepository.edit(command.userId, (account) => {
      previousKey = account.avatarUrl;
      account.updateProfile({ avatarUrl: key }, this.clock.now().toDate());
    });
    const user = requireFound(edited, ProfileNotFoundError);
    await this.sessionCache.refreshUser(user.id);

    if (previousKey && previousKey !== key) {
      await this.avatars.remove(previousKey);
    }

    return user.id;
  }
}
