import type { Option } from 'oxide.ts';
import type { UserEntity } from '../domain/user.entity';

/**
 * Who an account id belongs to, for a module that addresses, names or checks a
 * person and never changes their row. A module that writes the row
 * (`profile/`) takes `UserRepositoryPort` instead.
 */
export interface UserLookupPort {
  findOneById(id: string): Promise<Option<UserEntity>>;
}
