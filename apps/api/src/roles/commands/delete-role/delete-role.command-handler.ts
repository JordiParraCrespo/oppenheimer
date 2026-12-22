import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import {
  RoleNotFoundError,
  RoleSystemRoleImmutableError,
} from '../../application/role-errors.factory';
import { RoleGrantPolicy } from '../../application/role-grant.policy';
import type { RoleRepositoryPort } from '../../database/role.repository.port';
import { ROLE_REPOSITORY } from '../../roles.di-tokens';
import { DeleteRoleCommand } from './delete-role.command';

/** Existing assignments in the `user_role` join go with the role, by the database cascade. */
@CommandHandler(DeleteRoleCommand)
export class DeleteRoleCommandHandler implements ICommandHandler<DeleteRoleCommand, void> {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepositoryPort,
    private readonly grantPolicy: RoleGrantPolicy,
  ) {}

  async execute(command: DeleteRoleCommand): Promise<void> {
    const found = await this.roleRepository.findOneById(command.roleId, command.organizationId);
    const role = requireFound(found, RoleNotFoundError);
    if (role.isSystem) throw new RoleSystemRoleImmutableError();
    await this.grantPolicy.assertCanModify(
      command.actorId
        ? {
            id: command.actorId,
            role: command.actorRole,
            organizationId: command.organizationId,
          }
        : undefined,
      role,
    );

    role.delete();
    await this.roleRepository.delete(role);
  }
}
