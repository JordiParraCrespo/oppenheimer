import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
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
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateRoleCommand): Promise<AggregateID> {
    const actor = roleActorOf(command);
    if (command.permissions !== undefined) {
      await this.grantPolicy.assertGrantable(actor, command.permissions);
    }

    const found = await this.roleRepository.findOneById(command.roleId, command.organizationId);
    const role = requireFound(found, RoleNotFoundError);
    await this.grantPolicy.assertCanModify(actor, role);

    const { description, permissions } = command;
    const edited = await this.roleRepository.edit(role, (current) => {
      const now = this.clock.now().toDate();
      if (description !== undefined) current.updateDescription(description, now);
      if (permissions !== undefined) replaceRolePermissions(current, permissions, now);
    });
    return requireFound(edited, RoleNotFoundError).id;
  }
}
