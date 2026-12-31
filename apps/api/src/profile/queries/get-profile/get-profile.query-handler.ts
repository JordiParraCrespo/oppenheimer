import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { UserRepositoryPort } from '../../../users/database/user.repository.port';
import { USER_REPOSITORY } from '../../../users/user.di-tokens';
import type { AvatarStoragePort } from '../../infrastructure/avatar-storage.port';
import { ProfileNotFoundError } from '../../infrastructure/profile-error.util';
import { AVATAR_STORAGE } from '../../profile.di-tokens';
import { GetProfileQuery, type ProfileView } from './get-profile.query';

@QueryHandler(GetProfileQuery)
export class GetProfileQueryHandler implements IQueryHandler<GetProfileQuery, ProfileView> {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepositoryPort,
    @Inject(AVATAR_STORAGE)
    private readonly avatars: AvatarStoragePort,
  ) {}

  async execute(query: GetProfileQuery): Promise<ProfileView> {
    const found = await this.userRepository.findOneById(query.userId);
    const user = requireFound(found, ProfileNotFoundError);
    return { user, avatarUrl: await this.avatars.resolveUrl(user.avatarUrl) };
  }
}
