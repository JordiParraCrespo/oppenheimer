import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { userRoleCursor } from '../../application/user-role-cursor.policy';
import type { UserRoleRepositoryPort } from '../../database/user-role.repository.port';
import type { RoleEntity } from '../../domain/role.entity';
import { USER_ROLE_REPOSITORY } from '../../roles.di-tokens';
import { FindUserRolesPageQuery } from './find-user-roles-page.query';

/** One page of the roles a user holds, globally and in the request’s workspace. */
@QueryHandler(FindUserRolesPageQuery)
export class FindUserRolesPageQueryHandler
  implements IQueryHandler<FindUserRolesPageQuery, ListPage<RoleEntity>>
{
  constructor(@Inject(USER_ROLE_REPOSITORY) private readonly userRoles: UserRoleRepositoryPort) {}

  async execute({
    userId,
    organizationId,
    page,
  }: FindUserRolesPageQuery): Promise<ListPage<RoleEntity>> {
    return this.userRoles.findRolesPageForUser(
      userId,
      organizationId,
      listPageRequestOf(page, userRoleCursor),
    );
  }
}
