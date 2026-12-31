import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { UserId } from '@oppenheimer/shared';
import { mayChangeAccount } from '../../auth/domain/superadmin-protection.policy';
import { USER_LOOKUP } from '../user.di-tokens';
import type { AccountChangePort } from './account-change.port';
import { UserSuperadminProtectedError } from './user-errors.factory';
import type { UserLookupPort } from './user-lookup.port';

/** The admin plugin's own routes ask the same rule in `protectSuperadmins`. */
@Injectable()
export class AccountChangePolicy implements AccountChangePort {
  constructor(
    @Inject(USER_LOOKUP)
    private readonly users: UserLookupPort,
    private readonly config: ConfigService,
  ) {}

  async assertMayChange(actorId: UserId | undefined, targetId: UserId): Promise<void> {
    if (!actorId) return;
    const [actor, target] = await Promise.all([
      this.users.findOneById(actorId),
      this.users.findOneById(targetId),
    ]);
    // An account that is not there is the command's to answer.
    if (target.isNone()) return;
    const superadminIds = this.config.getOrThrow<string[]>('admin.superadminIds');
    const caller = actor.isSome() ? actor.unwrap() : { id: actorId };
    if (!mayChangeAccount(caller, target.unwrap(), superadminIds)) {
      throw new UserSuperadminProtectedError();
    }
  }
}
