import { Global, Module, type Provider, type Type } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CredentialIssuanceResolver } from './application/credential-issuance.resolver';
import type { CredentialResolverPort } from './application/credential-resolver.port';
import { CredentialResolverRegistry } from './application/credential-resolver.registry';
import { CredentialScopeResolver } from './application/credential-scope.resolver';
import { RequestTenantResolver } from './application/request-tenant.resolver';
import {
  CREDENTIAL_CUTOFF_REPOSITORY,
  CREDENTIAL_ISSUANCE,
  CREDENTIAL_SCOPE,
  CREDENTIAL_VERIFIER,
  DELEGATED_SESSION,
  DEVICE_ACCOUNTS,
  OAUTH_GRANT_REPOSITORY,
  REQUEST_TENANT,
  SESSION_CACHE,
  SESSION_SELECTION,
} from './auth.di-tokens';
import { CompletePasswordResetCommandHandler } from './commands/complete-password-reset/complete-password-reset.command-handler';
import { CompleteSignUpCommandHandler } from './commands/complete-sign-up/complete-sign-up.command-handler';
import { EraseOrganizationCommandHandler } from './commands/erase-organization/erase-organization.command-handler';
import { RotateDelegatedSessionsCommandHandler } from './commands/rotate-delegated-sessions/rotate-delegated-sessions.command-handler';
import { SignOutAllDeviceAccountsCommandHandler } from './commands/sign-out-all-device-accounts/sign-out-all-device-accounts.command-handler';
import { SignOutAllDeviceAccountsHttpController } from './commands/sign-out-all-device-accounts/sign-out-all-device-accounts.http.controller';
import { SignOutDeviceAccountCommandHandler } from './commands/sign-out-device-account/sign-out-device-account.command-handler';
import { SignOutDeviceAccountHttpController } from './commands/sign-out-device-account/sign-out-device-account.http.controller';
import { Account } from './database/account.orm-entity';
import { CredentialCutoffOrmEntity } from './database/credential-cutoff.orm-entity';
import { CredentialCutoffRepository } from './database/credential-cutoff.repository';
import { OAuthAccessTokenOrmEntity } from './database/oauth-access-token.orm-entity';
import { OAuthApplicationOrmEntity } from './database/oauth-application.orm-entity';
import { OAuthConsentOrmEntity } from './database/oauth-consent.orm-entity';
import { OAuthGrantRepository } from './database/oauth-grant.repository';
import { Session } from './database/session.orm-entity';
import { SessionSelectionRepository } from './database/session-selection.repository';
import { Verification } from './database/verification.orm-entity';
import { ApiAuthGuard } from './guards/api-auth.guard';
import { OptionalApiAuthGuard } from './guards/optional-api-auth.guard';
import { PoliciesGuard } from './guards/policies.guard';
import { ScopesGuard } from './guards/scopes.guard';
import { AuthCommandBusBridge } from './infrastructure/auth-command-bus.util';
import { BetterAuthCredentialVerifierAdapter } from './infrastructure/better-auth-credential-verifier.adapter';
import { BetterAuthSessionCacheAdapter } from './infrastructure/better-auth-session-cache.adapter';
import { DelegatedSessionAdapter } from './infrastructure/delegated-session.adapter';
import { DeviceAccountsGateway } from './infrastructure/device-accounts.gateway';
import { AuthEmailQueue, emailQueue } from './infrastructure/email-queue.util';
import { ListDeviceAccountsHttpController } from './queries/list-device-accounts/list-device-accounts.http.controller';
import { ListDeviceAccountsQueryHandler } from './queries/list-device-accounts/list-device-accounts.query-handler';

/**
 * The auth kernel: who is calling, with what credential, and whether the route
 * admits it. It knows nothing about the features built on it. A module that
 * owns a credential kind contributes a resolver with
 * {@link AuthModule.contributeCredentials}; what a principal may do comes
 * through the `ABILITY` port (bound by `roles`), who owns a credential through
 * `CREDENTIAL_OWNER` (bound by `users`), and an organization is deleted through
 * `ORGANIZATION_ERASURE` (bound by `organizations`). `auth-is-a-kernel` in
 * `.dependency-cruiser.cjs` enforces this.
 *
 * {@link ScopesGuard} is registered globally in `AppModule`; the other guards
 * are applied per controller. The Better Auth HTTP handler is mounted in
 * `AppModule` by the Better Auth Nest adapter's own module
 * (`BetterAuthModule.forRoot({ auth })`). Better Auth's organization and
 * team tables are registered by the modules that read them (`organizations`,
 * `authz`), not here.
 *
 * `@Global` like `RolesModule`: Nest instantiates a guard in the injector of
 * the module that uses it, so the guards' dependencies must resolve app-wide.
 */
@Global()
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([
      Session,
      Account,
      Verification,
      OAuthApplicationOrmEntity,
      OAuthAccessTokenOrmEntity,
      OAuthConsentOrmEntity,
      CredentialCutoffOrmEntity,
    ]),
  ],
  controllers: [
    ListDeviceAccountsHttpController,
    SignOutDeviceAccountHttpController,
    SignOutAllDeviceAccountsHttpController,
  ],
  providers: [
    // A root provider because the guard that reads it is an `APP_GUARD`,
    // outside any feature module's injector.
    CredentialResolverRegistry,
    // Hands the running app's CommandBus to the Better Auth hooks; see
    // `dispatchFromAuthHook` in auth-command-bus.util.ts.
    AuthCommandBusBridge,
    // The instance the Better Auth hooks queue on, provided so it closes with the app.
    { provide: AuthEmailQueue, useValue: emailQueue },
    CompleteSignUpCommandHandler,
    CompletePasswordResetCommandHandler,
    EraseOrganizationCommandHandler,
    RotateDelegatedSessionsCommandHandler,
    ListDeviceAccountsQueryHandler,
    SignOutDeviceAccountCommandHandler,
    SignOutAllDeviceAccountsCommandHandler,
    PoliciesGuard,
    ApiAuthGuard,
    OptionalApiAuthGuard,
    ScopesGuard,
    // The adapters are bound to the tokens their ports are named by. This is
    // the only place that decides Better Auth answers these questions.
    { provide: CREDENTIAL_VERIFIER, useClass: BetterAuthCredentialVerifierAdapter },
    { provide: CREDENTIAL_SCOPE, useClass: CredentialScopeResolver },
    { provide: CREDENTIAL_ISSUANCE, useClass: CredentialIssuanceResolver },
    { provide: DELEGATED_SESSION, useClass: DelegatedSessionAdapter },
    { provide: DEVICE_ACCOUNTS, useClass: DeviceAccountsGateway },
    { provide: SESSION_CACHE, useClass: BetterAuthSessionCacheAdapter },
    { provide: SESSION_SELECTION, useClass: SessionSelectionRepository },
    { provide: REQUEST_TENANT, useClass: RequestTenantResolver },
    { provide: OAUTH_GRANT_REPOSITORY, useClass: OAuthGrantRepository },
    { provide: CREDENTIAL_CUTOFF_REPOSITORY, useClass: CredentialCutoffRepository },
  ],
  // Guards are inbound adapters other modules apply with `@UseGuards`; the rest
  // is published as tokens, so nothing downstream names a concrete class.
  exports: [
    PoliciesGuard,
    ApiAuthGuard,
    OptionalApiAuthGuard,
    ScopesGuard,
    CredentialResolverRegistry,
    CREDENTIAL_ISSUANCE,
    CREDENTIAL_SCOPE,
    DELEGATED_SESSION,
    REQUEST_TENANT,
    SESSION_CACHE,
    SESSION_SELECTION,
    TypeOrmModule,
  ],
})
export class AuthModule {
  /**
   * The providers a module adds to contribute its own credential kinds:
   *
   * ```ts
   * providers: [...AuthModule.contributeCredentials([ApiTokenCredentialResolver])]
   * ```
   *
   * They go in the feature module's `providers`, not an imported module of the
   * kernel's: the resolver is then constructed in the injector of the module
   * that owns the credential and injects its repository ports without anything
   * published application-wide. Only the registry, provided globally, is
   * reached across. Nest constructs every declared provider, so the factory
   * below runs although nothing injects it.
   */
  static contributeCredentials(resolvers: Type<CredentialResolverPort>[]): Provider[] {
    return [
      ...resolvers,
      {
        // The token is unique per call so two contributions in one module
        // cannot overwrite one another.
        provide: Symbol('CREDENTIAL_CONTRIBUTION'),
        inject: [CredentialResolverRegistry, ...resolvers],
        useFactory: (
          registry: CredentialResolverRegistry,
          ...contributed: CredentialResolverPort[]
        ) => {
          registry.registerAll(contributed);
          return contributed;
        },
      },
    ];
  }
}
