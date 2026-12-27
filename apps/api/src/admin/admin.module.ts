import { Module, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Session } from '../auth/database/session.orm-entity';
import { ACCOUNT_SESSION_REPOSITORY, ADMIN_AUTH } from './admin.di-tokens';
import { AdminUpdateUserCommandHandler } from './commands/admin-update-user/admin-update-user.command-handler';
import { AdminUpdateUserHttpController } from './commands/admin-update-user/admin-update-user.http.controller';
import { BanUserCommandHandler } from './commands/ban-user/ban-user.command-handler';
import { BanUserHttpController } from './commands/ban-user/ban-user.http.controller';
import { CreateUserCommandHandler } from './commands/create-user/create-user.command-handler';
import { CreateUserHttpController } from './commands/create-user/create-user.http.controller';
import { ImpersonateUserCommandHandler } from './commands/impersonate-user/impersonate-user.command-handler';
import { ImpersonateUserHttpController } from './commands/impersonate-user/impersonate-user.http.controller';
import { RemoveUserCommandHandler } from './commands/remove-user/remove-user.command-handler';
import { RemoveUserHttpController } from './commands/remove-user/remove-user.http.controller';
import { RevokeUserSessionCommandHandler } from './commands/revoke-user-session/revoke-user-session.command-handler';
import { RevokeUserSessionHttpController } from './commands/revoke-user-session/revoke-user-session.http.controller';
import { RevokeUserSessionsCommandHandler } from './commands/revoke-user-sessions/revoke-user-sessions.command-handler';
import { RevokeUserSessionsHttpController } from './commands/revoke-user-sessions/revoke-user-sessions.http.controller';
import { SetUserPasswordCommandHandler } from './commands/set-user-password/set-user-password.command-handler';
import { SetUserPasswordHttpController } from './commands/set-user-password/set-user-password.http.controller';
import { SetUserRoleCommandHandler } from './commands/set-user-role/set-user-role.command-handler';
import { SetUserRoleHttpController } from './commands/set-user-role/set-user-role.http.controller';
import { StopImpersonatingCommandHandler } from './commands/stop-impersonating/stop-impersonating.command-handler';
import { StopImpersonatingHttpController } from './commands/stop-impersonating/stop-impersonating.http.controller';
import { UnbanUserCommandHandler } from './commands/unban-user/unban-user.command-handler';
import { UnbanUserHttpController } from './commands/unban-user/unban-user.http.controller';
import { AccountSessionRepository } from './database/account-session.repository';
import { AdminAuthGateway } from './infrastructure/admin-auth.gateway';
import { GetUserHttpController } from './queries/get-user/get-user.http.controller';
import { GetUserQueryHandler } from './queries/get-user/get-user.query-handler';
import { ListUserSessionsHttpController } from './queries/list-user-sessions/list-user-sessions.http.controller';
import { ListUserSessionsQueryHandler } from './queries/list-user-sessions/list-user-sessions.query-handler';
import { ListUserSessionsPageHttpController } from './queries/list-user-sessions-page/list-user-sessions-page.http.controller';
import { ListUserSessionsPageQueryHandler } from './queries/list-user-sessions-page/list-user-sessions-page.query-handler';
import { ListUsersHttpController } from './queries/list-users/list-users.http.controller';
import { ListUsersQueryHandler } from './queries/list-users/list-users.query-handler';

// Registration order is the order the routes are matched and documented in:
// the static `stop-impersonating` and `users/:id/sessions/revoke` ahead of the
// bare `users/:id`.
const httpControllers = [
  ListUsersHttpController,
  CreateUserHttpController,
  StopImpersonatingHttpController,
  RevokeUserSessionHttpController,
  GetUserHttpController,
  AdminUpdateUserHttpController,
  RemoveUserHttpController,
  SetUserRoleHttpController,
  BanUserHttpController,
  UnbanUserHttpController,
  ImpersonateUserHttpController,
  ListUserSessionsHttpController,
  ListUserSessionsPageHttpController,
  RevokeUserSessionsHttpController,
  SetUserPasswordHttpController,
];

const commandHandlers: Provider[] = [
  CreateUserCommandHandler,
  AdminUpdateUserCommandHandler,
  RemoveUserCommandHandler,
  SetUserRoleCommandHandler,
  SetUserPasswordCommandHandler,
  BanUserCommandHandler,
  UnbanUserCommandHandler,
  ImpersonateUserCommandHandler,
  StopImpersonatingCommandHandler,
  RevokeUserSessionCommandHandler,
  RevokeUserSessionsCommandHandler,
];

const queryHandlers: Provider[] = [
  ListUsersQueryHandler,
  GetUserQueryHandler,
  ListUserSessionsQueryHandler,
  ListUserSessionsPageQueryHandler,
];

const repositories: Provider[] = [
  { provide: ACCOUNT_SESSION_REPOSITORY, useClass: AccountSessionRepository },
];

const adapters: Provider[] = [{ provide: ADMIN_AUTH, useClass: AdminAuthGateway }];

/**
 * Platform user management under `/v1/admin`, gated by CASL `manage User`
 * (all but `stop-impersonating`, which the impersonated session calls). Better
 * Auth's admin plugin owns the accounts, so there is no aggregate; a port
 * (`infrastructure/admin-auth.port.ts`), a gateway over `auth.api.*` and a
 * slice per operation give the generated api-client the same typed,
 * Swagger-documented surface as every other module.
 */
@Module({
  imports: [CqrsModule, TypeOrmModule.forFeature([Session])],
  controllers: [...httpControllers],
  providers: [...commandHandlers, ...queryHandlers, ...adapters, ...repositories],
})
export class AdminModule {}
