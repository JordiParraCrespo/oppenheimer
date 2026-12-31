import { QueryBase } from '@oppenheimer/backend-ddd';
import type { UserEntity } from '../../../users/domain/user.entity';

export class GetProfileQuery extends QueryBase {
  readonly userId: string;

  constructor(userId: string) {
    super();
    this.userId = userId;
  }
}

/** The caller's account, and their picture as a URL a browser can load. */
export interface ProfileView {
  user: UserEntity;
  avatarUrl: string | null;
}
