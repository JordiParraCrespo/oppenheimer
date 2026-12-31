import { Inject } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { DeleteUserCommand } from '../../../users/commands/delete-user/delete-user.command';
import { UserErrors } from '../../../users/domain/user.errors';
import { ADMIN_AUTH } from '../../admin.di-tokens';
import type { AdminSuccessResponseDto } from '../../dtos/admin-user.response.dto';
import type { AdminAuthPort } from '../../infrastructure/admin-auth.port';
import {
  AdminSelfTargetForbiddenError,
  AdminSuperadminProtectedError,
  AdminUpstreamFailedError,
  AdminUserNotFoundError,
} from '../../infrastructure/admin-error.util';
import { RemoveUserCommand } from './remove-user.command';

/**
 * The admin plugin says who may delete an account; `DeleteUserCommand` deletes
 * it, as `DELETE /users/{id}` does, because only the modules that own what an
 * account holds can let go of it first.
 */
@CommandHandler(RemoveUserCommand)
export class RemoveUserCommandHandler
  implements ICommandHandler<RemoveUserCommand, AdminSuccessResponseDto>
{
  constructor(
    @Inject(ADMIN_AUTH)
    private readonly admin: AdminAuthPort,
    private readonly commandBus: CommandBus,
  ) {}

  async execute(command: RemoveUserCommand): Promise<AdminSuccessResponseDto> {
    await this.admin.assertMayDeleteUsers(command.headers);
    // Postgres reads an id in either case.
    if (command.userId.toLowerCase() === command.actorId.toLowerCase())
      throw new AdminSelfTargetForbiddenError();
    try {
      await this.commandBus.execute<DeleteUserCommand, void>(
        new DeleteUserCommand({ userId: command.userId, actorId: command.actorId }),
      );
    } catch (error) {
      if (error instanceof AppError && error.code === UserErrors.NOT_FOUND.code) {
        throw new AdminUserNotFoundError({ cause: error });
      }
      if (error instanceof AppError && error.code === UserErrors.SUPERADMIN_PROTECTED.code) {
        throw new AdminSuperadminProtectedError({ cause: error });
      }
      if (error instanceof AppError) throw error;
      throw new AdminUpstreamFailedError({ cause: error });
    }
    return { success: true };
  }
}
