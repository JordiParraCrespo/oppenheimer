import { Global, Module, type Provider, type Type } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CREDENTIAL_OWNER } from '../auth/auth.di-tokens';
import { AccountChangePolicy } from './application/account-change.policy';
import type { AccountErasurePort, AccountHoldPort } from './application/account-erasure.port';
import { AccountErasureRegistry } from './application/account-erasure.registry';
import { UserDeactivatedDomainEventHandler } from './application/event-handlers/user-deactivated.domain-event-handler';
import { UserDeletedDomainEventHandler } from './application/event-handlers/user-deleted.domain-event-handler';
import { DeleteOwnAccountHttpController } from './commands/delete-own-account/delete-own-account.http.controller';
import { DeleteUserCommandHandler } from './commands/delete-user/delete-user.command-handler';
import { DeleteUserHttpController } from './commands/delete-user/delete-user.http.controller';
import { UpdateUserCommandHandler } from './commands/update-user/update-user.command-handler';
import { UpdateUserHttpController } from './commands/update-user/update-user.http.controller';
import { UserMapper } from './database/user.mapper';
import { UserOrmEntity } from './database/user.orm-entity';
import { UserRepository } from './database/user.repository';
import { UserResponseMapper } from './dtos/user-response.mapper';
import { AccountSessionsGateway } from './infrastructure/account-sessions.gateway';
import { UserCredentialOwnerAdapter } from './infrastructure/credential-owner.adapter';
import { FindUserByIdHttpController } from './queries/find-user-by-id/find-user-by-id.http.controller';
import { FindUserByIdQueryHandler } from './queries/find-user-by-id/find-user-by-id.query-handler';
import { FindUsersHttpController } from './queries/find-users/find-users.http.controller';
import { FindUsersQueryHandler } from './queries/find-users/find-users.query-handler';
import { GetMeHttpController } from './queries/get-me/get-me.http.controller';
import { GetMyPermissionsHttpController } from './queries/get-my-permissions/get-my-permissions.http.controller';
import { GetMyPermissionsQueryHandler } from './queries/get-my-permissions/get-my-permissions.query-handler';
import { ACCOUNT_CHANGE, ACCOUNT_SESSIONS, USER_LOOKUP, USER_REPOSITORY } from './user.di-tokens';

// Controller registration order matters: `me` must be matched before `:id`.
const httpControllers = [
  FindUsersHttpController,
  GetMeHttpController,
  GetMyPermissionsHttpController,
  FindUserByIdHttpController,
  UpdateUserHttpController,
  DeleteUserHttpController,
  DeleteOwnAccountHttpController,
];

const commandHandlers: Provider[] = [UpdateUserCommandHandler, DeleteUserCommandHandler];

const queryHandlers: Provider[] = [
  FindUsersQueryHandler,
  FindUserByIdQueryHandler,
  GetMyPermissionsQueryHandler,
];

const eventHandlers: Provider[] = [
  UserDeletedDomainEventHandler,
  UserDeactivatedDomainEventHandler,
];

const mappers: Provider[] = [UserMapper, UserResponseMapper];

const repositories: Provider[] = [
  { provide: USER_REPOSITORY, useClass: UserRepository },
  { provide: USER_LOOKUP, useExisting: USER_REPOSITORY },
];

const ports: Provider[] = [
  { provide: CREDENTIAL_OWNER, useClass: UserCredentialOwnerAdapter },
  { provide: ACCOUNT_SESSIONS, useClass: AccountSessionsGateway },
  { provide: ACCOUNT_CHANGE, useClass: AccountChangePolicy },
];

/**
 * `@Global` for one binding: the auth kernel resolves an OAuth grant in
 * `AuthModule`'s injector and asks who it belongs to through
 * `CREDENTIAL_OWNER`, but may not import this module (`auth-is-a-kernel` in
 * `.dependency-cruiser.cjs`).
 */
@Global()
@Module({
  imports: [CqrsModule, TypeOrmModule.forFeature([UserOrmEntity])],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    ...eventHandlers,
    ...mappers,
    ...repositories,
    ...ports,
    AccountErasureRegistry,
  ],
  exports: [
    USER_REPOSITORY,
    USER_LOOKUP,
    CREDENTIAL_OWNER,
    TypeOrmModule,
    AccountErasureRegistry,
    ACCOUNT_CHANGE,
  ],
})
export class UsersModule {
  /**
   * The providers a module adds to say what goes with an account:
   *
   * ```ts
   * providers: [...UsersModule.contributeAccountErasure([HostAccountErasure])]
   * ```
   *
   * Built in the injector of the module that owns the rows, so it uses that module's own
   * repository and nothing is published application-wide.
   */
  static contributeAccountErasure(contributions: Type<AccountErasurePort>[]): Provider[] {
    return [
      ...contributions,
      {
        provide: Symbol('ACCOUNT_ERASURE_CONTRIBUTION'),
        inject: [AccountErasureRegistry, ...contributions],
        useFactory: (registry: AccountErasureRegistry, ...contributed: AccountErasurePort[]) => {
          registry.registerAll(contributed);
          return contributed;
        },
      },
    ];
  }

  /** The same for what refuses to lose an account ({@link AccountHoldPort}). */
  static contributeAccountHolds(holds: Type<AccountHoldPort>[]): Provider[] {
    return [
      ...holds,
      {
        provide: Symbol('ACCOUNT_HOLD_CONTRIBUTION'),
        inject: [AccountErasureRegistry, ...holds],
        useFactory: (registry: AccountErasureRegistry, ...contributed: AccountHoldPort[]) => {
          registry.registerHolds(contributed);
          return contributed;
        },
      },
    ];
  }
}
