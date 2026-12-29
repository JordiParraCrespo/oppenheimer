import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { SessionCachePort } from '../../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../../auth/auth.di-tokens';
import type { AccountChangePort } from '../../application/account-change.port';
import { AccountErasureRegistry } from '../../application/account-erasure.registry';
import {
  UserDeleteConfirmationMismatchError,
  UserNotFoundError,
} from '../../application/user-errors.factory';
import type { UserRepositoryPort } from '../../database/user.repository.port';
import { ACCOUNT_CHANGE, USER_REPOSITORY } from '../../user.di-tokens';
import { DeleteUserCommand } from './delete-user.command';

/**
 * An admin's `DELETE /users/{id}` and a person's own `DELETE /profile`.
 *
 * An account that a workspace staying behind still names is refused before anything
 * goes. Then what it holds elsewhere goes, through the owning modules'
 * contributions (`AccountErasureRegistry`). The user row goes last, and its sign-ins,
 * tokens, grants, hosts and preferences cascade from it in that one write, so no
 * failure leaves an account without its sign-ins. Every step is idempotent, so a
 * delete that failed part way is asked again.
 *
 * The cascade leaves Better Auth's cached session copies, which would keep the deleted
 * account's cookie working until expiry, so they are evicted first (a failure stops
 * the deletion before anything is gone) and again after the delete, for a sign-in that
 * landed in between.
 */
@CommandHandler(DeleteUserCommand)
export class DeleteUserCommandHandler implements ICommandHandler<DeleteUserCommand, void> {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepositoryPort,
    private readonly erasure: AccountErasureRegistry,
    @Inject(SESSION_CACHE)
    private readonly sessionCache: SessionCachePort,
    @Inject(ACCOUNT_CHANGE)
    private readonly accountChange: AccountChangePort,
  ) {}

  async execute(command: DeleteUserCommand): Promise<void> {
    await this.accountChange.assertMayChange(command.actorId, command.userId);
    const found = await this.userRepository.findOneById(command.userId);
    const user = requireFound(found, UserNotFoundError);

    if (
      command.confirmation !== undefined &&
      command.confirmation.trim().toLowerCase() !== user.email.toLowerCase()
    ) {
      throw new UserDeleteConfirmationMismatchError();
    }

    await this.erasure.assertErasable(user.id);
    await this.sessionCache.evictUser(user.id);
    await this.erasure.eraseFor(user.id);
    user.delete();
    await this.userRepository.delete(user);
    await this.sessionCache.evictUser(user.id);
  }
}
