import type { Paginated, RepositoryPort } from '@oppenheimer/backend-ddd';
import type { Role, UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { UserEntity } from '../domain/user.entity';

export interface FindUsersParams {
  page: number;
  limit: number;
  role?: Role;
  search?: string;
}

/**
 * No `save`: Better Auth, an admin and the person all write this row, so a copy
 * loaded earlier may not be written back over it. An edit is `edit`.
 */
export interface UserRepositoryPort extends Omit<RepositoryPort<UserEntity>, 'save'> {
  /**
   * Applies `change` to the account as it is now, holding its row until the
   * result and the events it raised are committed. What `change` reads is
   * current, and what it leaves alone stays as any other writer left it; when it
   * throws, nothing is written. `None` when there is no such account.
   */
  edit(id: UserId, change: (user: UserEntity) => void): Promise<Option<UserEntity>>;
  findOneByEmail(email: string): Promise<Option<UserEntity>>;
  findUsers(params: FindUsersParams): Promise<Paginated<UserEntity>>;
}
