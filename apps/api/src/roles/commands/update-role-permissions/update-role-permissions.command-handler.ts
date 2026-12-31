import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { RoleNotFoundError } from '../../application/role-errors.factory';
import { RoleGrantPolicy, roleActorOf } from '../../application/role-grant.policy';
import { replaceRolePermissions } from '../../application/role-permissions.policy';
import type { RoleRepositoryPort } from '../../database/role.repository.port';
import { ROLE_REPOSITORY } from '../../roles.di-tokens';
import { UpdateRolePermissionsCommand } from './update-role-permissions.command';

/** Replaces a role's full permission set — the granular permission editor. */
@CommandHandler(UpdateRolePermissionsCommand)
export class UpdateRolePermissionsCommandHandler
  implements ICommandHandler<UpdateRolePermissionsCommand, AggregateID>
{
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepositoryPort,
    private readonly grantPolicy: RoleGrantPolicy,
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateRolePermissionsCommand): Promise<AggregateID> {
    const actor = roleActorOf(command);
    await this.grantPolicy.assertGrantable(actor, command.permissions);

    const found = await this.roleRepository.findOneById(command.roleId, command.organizationId);
    const role = requireFound(found, RoleNotFoundError);
    await this.grantPolicy.assertCanModify(actor, role);

    const edited = await this.roleRepository.edit(role, (current) =>
      replaceRolePermissions(current, command.permissions, this.clock.now().toDate()),
    );
    return requireFound(edited, RoleNotFoundError).id;
  }
}
