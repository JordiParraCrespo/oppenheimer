import { Global, Module, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ABILITY } from '../auth/auth.di-tokens';
import { UsersModule } from '../users/user.module';
import { AbilityFactory } from './application/ability.factory';
import { GlobalRoleRegistry } from './application/global-role.registry';
import { RoleGrantPolicy } from './application/role-grant.policy';
import { AssignDefaultRoleCommandHandler } from './commands/assign-default-role/assign-default-role.command-handler';
import { AssignUserRolesCommandHandler } from './commands/assign-user-roles/assign-user-roles.command-handler';
import { AssignUserRolesHttpController } from './commands/assign-user-roles/assign-user-roles.http.controller';
import { CreateRoleCommandHandler } from './commands/create-role/create-role.command-handler';
import { CreateRoleHttpController } from './commands/create-role/create-role.http.controller';
import { DeleteRoleCommandHandler } from './commands/delete-role/delete-role.command-handler';
import { DeleteRoleHttpController } from './commands/delete-role/delete-role.http.controller';
import { UpdateRoleCommandHandler } from './commands/update-role/update-role.command-handler';
import { UpdateRoleHttpController } from './commands/update-role/update-role.http.controller';
import { UpdateRolePermissionsCommandHandler } from './commands/update-role-permissions/update-role-permissions.command-handler';
import { UpdateRolePermissionsHttpController } from './commands/update-role-permissions/update-role-permissions.http.controller';
import { AuthzVersionRepository } from './database/authz-version.repository';
import { RoleOrmEntity } from './database/role.orm-entity';
import { RoleRepository } from './database/role.repository';
import { RoleCatalogVersionOrmEntity } from './database/role-catalog-version.orm-entity';
import { RoleMapper } from './database/roles.mapper';
import { UserRoleOrmEntity } from './database/user-role.orm-entity';
import { UserRoleRepository } from './database/user-role.repository';
import { UserRoleVersionOrmEntity } from './database/user-role-version.orm-entity';
import { RoleResponseMapper } from './dtos/roles-response.mapper';
import { FindRoleByIdHttpController } from './queries/find-role-by-id/find-role-by-id.http.controller';
import { FindRoleByIdQueryHandler } from './queries/find-role-by-id/find-role-by-id.query-handler';
import { FindRolesHttpController } from './queries/find-roles/find-roles.http.controller';
import { FindRolesQueryHandler } from './queries/find-roles/find-roles.query-handler';
import { FindUserRolesHttpController } from './queries/find-user-roles/find-user-roles.http.controller';
import { FindUserRolesQueryHandler } from './queries/find-user-roles/find-user-roles.query-handler';
import { FindUserRolesPageHttpController } from './queries/find-user-roles-page/find-user-roles-page.http.controller';
import { FindUserRolesPageQueryHandler } from './queries/find-user-roles-page/find-user-roles-page.query-handler';
import {
  AUTHZ_VERSION_REPOSITORY,
  ROLE_BY_NAME_READER,
  ROLE_REPOSITORY,
  USER_ROLE_REPOSITORY,
} from './roles.di-tokens';

// Register list/static routes before parameterized ones.
const httpControllers = [
  FindRolesHttpController,
  CreateRoleHttpController,
  FindRoleByIdHttpController,
  UpdateRoleHttpController,
  UpdateRolePermissionsHttpController,
  DeleteRoleHttpController,
  FindUserRolesHttpController,
  FindUserRolesPageHttpController,
  AssignUserRolesHttpController,
];

const commandHandlers: Provider[] = [
  AssignDefaultRoleCommandHandler,
  CreateRoleCommandHandler,
  UpdateRoleCommandHandler,
  UpdateRolePermissionsCommandHandler,
  DeleteRoleCommandHandler,
  AssignUserRolesCommandHandler,
];

const queryHandlers: Provider[] = [
  FindRolesQueryHandler,
  FindRoleByIdQueryHandler,
  FindUserRolesQueryHandler,
  FindUserRolesPageQueryHandler,
];

const mappers: Provider[] = [RoleMapper, RoleResponseMapper];

const repositories: Provider[] = [
  { provide: ROLE_REPOSITORY, useClass: RoleRepository },
  { provide: ROLE_BY_NAME_READER, useExisting: ROLE_REPOSITORY },
  { provide: USER_ROLE_REPOSITORY, useClass: UserRoleRepository },
  { provide: AUTHZ_VERSION_REPOSITORY, useClass: AuthzVersionRepository },
];

/**
 * Roles / RBAC module. Marked `@Global` so the {@link AbilityFactory}, bound
 * here to the auth kernel's `ABILITY` port that `PoliciesGuard` reads in every
 * feature module, and the repository ports are available application-wide
 * without circular module imports.
 */
@Global()
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([
      RoleOrmEntity,
      UserRoleOrmEntity,
      RoleCatalogVersionOrmEntity,
      UserRoleVersionOrmEntity,
    ]),
    UsersModule,
  ],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    ...mappers,
    ...repositories,
    GlobalRoleRegistry,
    AbilityFactory,
    { provide: ABILITY, useExisting: AbilityFactory },
    RoleGrantPolicy,
  ],
  exports: [
    ROLE_REPOSITORY,
    ROLE_BY_NAME_READER,
    USER_ROLE_REPOSITORY,
    AbilityFactory,
    ABILITY,
    RoleGrantPolicy,
    RoleMapper,
    TypeOrmModule,
  ],
})
export class RolesModule {}
