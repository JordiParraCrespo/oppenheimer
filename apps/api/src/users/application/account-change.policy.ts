import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mayChangeAccount } from '../../auth/domain/superadmin-protection.policy';
import { USER_LOOKUP } from '../user.di-tokens';
import { UserSuperadminProtectedError } from './user-errors.factory';
import type { UserLookupPort } from './user-lookup.port';

/**
 * Whether this person may change that account, where the caller's permissions
 * only say that they may change accounts. The admin plugin's own routes ask the
 * same rule in `protectSuperadmins`.
 */
@Injectable()
export class AccountChangePolicy {
  constructor(
    @Inject(USER_LOOKUP)
    private readonly users: UserLookupPort,
    private readonly config: ConfigService,
  ) {}

  /** No actor is an internal caller, or a person acting on their own account. */
  async assertMayChange(actorId: string | undefined, targetId: string): Promise<void> {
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
