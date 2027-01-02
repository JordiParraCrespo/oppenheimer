import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import type { UserEntity } from '../../../users/domain/user.entity';

export class GetProfileQuery extends QueryBase {
  readonly userId: UserId;

  constructor(userId: UserId) {
    super();
    this.userId = userId;
  }
}

/** The caller's account, and their picture as a URL a browser can load. */
export interface ProfileView {
  user: UserEntity;
  avatarUrl: string | null;
}
