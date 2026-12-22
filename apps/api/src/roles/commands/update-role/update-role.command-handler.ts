import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { RoleNotFoundError } from '../../application/role-errors.factory';
import { RoleGrantPolicy, roleActorOf } from '../../application/role-grant.policy';
import { replaceRolePermissions } from '../../application/role-permissions.policy';
import type { RoleRepositoryPort } from '../../database/role.repository.port';
import { ROLE_REPOSITORY } from '../../roles.di-tokens';
import { UpdateRoleCommand } from './update-role.command';

@CommandHandler(UpdateRoleCommand)
export class UpdateRoleCommandHandler implements ICommandHandler<UpdateRoleCommand, AggregateID> {
  constructor(
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepositoryPort,
    private readonly grantPolicy: RoleGrantPolicy,
  ) {}

  async execute(command: UpdateRoleCommand): Promise<AggregateID> {
    const actor = roleActorOf(command);
    if (command.permissions !== undefined) {
      await this.grantPolicy.assertGrantable(actor, command.permissions);
    }

    const found = await this.roleRepository.findOneById(command.roleId, command.organizationId);
    const role = requireFound(found, RoleNotFoundError);
    await this.grantPolicy.assertCanModify(actor, role);

    if (command.description !== undefined) {
      role.updateDescription(command.description);
    }
    if (command.permissions !== undefined) {
      replaceRolePermissions(role, command.permissions);
    }

    await this.roleRepository.save(role);
    return role.id;
  }
}
