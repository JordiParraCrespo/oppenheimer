import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { AccountChangePort } from '../../../users/application/account-change.port';
import type { UserLookupPort } from '../../../users/application/user-lookup.port';
import { UserErrors } from '../../../users/domain/user.errors';
import { ACCOUNT_CHANGE, USER_LOOKUP } from '../../../users/user.di-tokens';
import { RoleNotFoundError } from '../../application/role-errors.factory';
import { RoleGrantPolicy, roleActorOf } from '../../application/role-grant.policy';
import type { RoleRepositoryPort } from '../../database/role.repository.port';
import type { UserRoleRepositoryPort } from '../../database/user-role.repository.port';
import { ROLE_REPOSITORY, USER_ROLE_REPOSITORY } from '../../roles.di-tokens';
import { AssignUserRolesCommand } from './assign-user-roles.command';

/**
 * Replaces the set of roles assigned to a user. Validates that the user and
 * every referenced role exist before writing the join, so callers get a clean
 * 404 rather than a foreign-key error.
 */
@CommandHandler(AssignUserRolesCommand)
export class AssignUserRolesCommandHandler
  implements ICommandHandler<AssignUserRolesCommand, void>
{
  constructor(
    @Inject(USER_LOOKUP)
    private readonly userRepository: UserLookupPort,
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepositoryPort,
    @Inject(USER_ROLE_REPOSITORY)
    private readonly userRoleRepository: UserRoleRepositoryPort,
    private readonly grantPolicy: RoleGrantPolicy,
    @Inject(ACCOUNT_CHANGE)
    private readonly accountChange: AccountChangePort,
  ) {}

  async execute(command: AssignUserRolesCommand): Promise<void> {
    const user = await this.userRepository.findOneById(command.userId);
    requireFound(user, UserErrors.NOT_FOUND);
    // Whatever the roles are: taking one away, or giving one that denies,
    // changes what the account may do as surely as a password does.
    await this.accountChange.assertMayChange(command.actorId, command.userId);

    const uniqueRoleIds = [...new Set(command.roleIds)];
    const roles =
      command.organizationId === undefined
        ? await this.roleRepository.findByIds(uniqueRoleIds)
        : await this.roleRepository.findByIds(uniqueRoleIds, command.organizationId);
    if (roles.length !== uniqueRoleIds.length) throw new RoleNotFoundError();

    // No privilege escalation: assigning a role grants its permissions to the
    // target, so the caller must already hold everything those roles confer.
    // Role writes make the same check; this is the other path, a lesser admin
    // assigning a role that outranks them.
    await this.grantPolicy.assertGrantable(
      roleActorOf(command),
      roles.flatMap((role) => role.permissions.map((permission) => permission.toDefinition())),
    );

    if (command.organizationId === undefined) {
      await this.userRoleRepository.setRolesForUser(command.userId, uniqueRoleIds);
    } else {
      await this.userRoleRepository.setRolesForUser(
        command.userId,
        uniqueRoleIds,
        command.organizationId,
      );
    }
  }
}
