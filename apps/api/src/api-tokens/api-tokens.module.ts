import { Global, Module, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { MemberOrmEntity } from '../organizations/database/member.orm-entity';
import { API_TOKEN_REPOSITORY, ORGANIZATION_MEMBERSHIP_READER } from './api-tokens.di-tokens';
import { ApiTokenCredentialResolver } from './application/api-token-credential.resolver';
import { ApiTokenRevokedDomainEventHandler } from './application/event-handlers/api-token-revoked.domain-event-handler';
import { MembershipEndedDomainEventHandler } from './application/event-handlers/membership-ended.domain-event-handler';
import { OrganizationDeletedDomainEventHandler } from './application/event-handlers/organization-deleted.domain-event-handler';
import { PasswordResetDomainEventHandler } from './application/event-handlers/password-reset.domain-event-handler';
import { CreateApiTokenCommandHandler } from './commands/create-api-token/create-api-token.command-handler';
import { CreateApiTokenHttpController } from './commands/create-api-token/create-api-token.http.controller';
import { RevokeApiTokenCommandHandler } from './commands/revoke-api-token/revoke-api-token.command-handler';
import { RevokeApiTokenHttpController } from './commands/revoke-api-token/revoke-api-token.http.controller';
import { ApiTokenOrmEntity } from './database/api-token.orm-entity';
import { ApiTokenRepository } from './database/api-token.repository';
import { ApiTokenMapper } from './database/api-tokens.mapper';
import { OrganizationMembershipRepository } from './database/organization-membership.repository';
import { ApiTokenResponseMapper } from './dtos/api-tokens-response.mapper';
import { CurrentCredentialResponseMapper } from './dtos/current-credential-response.mapper';
import { FindApiTokenByIdQueryHandler } from './queries/find-api-token-by-id/find-api-token-by-id.query-handler';
import { FindApiTokensHttpController } from './queries/find-api-tokens/find-api-tokens.http.controller';
import { FindApiTokensQueryHandler } from './queries/find-api-tokens/find-api-tokens.query-handler';
import { FindApiTokensPageHttpController } from './queries/find-api-tokens-page/find-api-tokens-page.http.controller';
import { FindApiTokensPageQueryHandler } from './queries/find-api-tokens-page/find-api-tokens-page.query-handler';
import { FindCurrentCredentialHttpController } from './queries/find-current-credential/find-current-credential.http.controller';
import { FindCurrentCredentialQueryHandler } from './queries/find-current-credential/find-current-credential.query-handler';
import { FindGrantablePermissionsHttpController } from './queries/find-grantable-permissions/find-grantable-permissions.http.controller';
import { FindGrantablePermissionsQueryHandler } from './queries/find-grantable-permissions/find-grantable-permissions.query-handler';

// `GET permissions` stays registered before any `:id` route, so one never shadows it.
const httpControllers = [
  FindCurrentCredentialHttpController,
  FindApiTokensHttpController,
  FindApiTokensPageHttpController,
  FindGrantablePermissionsHttpController,
  CreateApiTokenHttpController,
  RevokeApiTokenHttpController,
];

const commandHandlers: Provider[] = [CreateApiTokenCommandHandler, RevokeApiTokenCommandHandler];

const queryHandlers: Provider[] = [
  FindApiTokensQueryHandler,
  FindApiTokensPageQueryHandler,
  FindApiTokenByIdQueryHandler,
  FindGrantablePermissionsQueryHandler,
  FindCurrentCredentialQueryHandler,
];

const repositories: Provider[] = [
  { provide: API_TOKEN_REPOSITORY, useClass: ApiTokenRepository },
  {
    provide: ORGANIZATION_MEMBERSHIP_READER,
    useClass: OrganizationMembershipRepository,
  },
];

/**
 * It owns a credential kind, so what an `oppenheimer_pat_…` secret is stays
 * here: the resolver below is contributed to the auth kernel
 * (`AuthModule.contributeCredentials`) and built in this module's injector.
 *
 * `@Global` publishes the token repository application-wide. Token
 * authentication does not need it, so dropping it is a question of who else
 * reads the port.
 */
@Global()
@Module({
  imports: [CqrsModule, TypeOrmModule.forFeature([ApiTokenOrmEntity, MemberOrmEntity])],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    ...repositories,
    ApiTokenMapper,
    ApiTokenResponseMapper,
    CurrentCredentialResponseMapper,
    ...AuthModule.contributeCredentials([ApiTokenCredentialResolver]),
    // Revoking a token has to reach the session cached for it; the kernel
    // publishes the port, this module knows when to call it.
    ApiTokenRevokedDomainEventHandler,
    // A password reset takes back the tokens minted before it; the kernel
    // raises the event, this module owns what it costs a token.
    PasswordResetDomainEventHandler,
    // A token pinned to an organization is revoked when its owner's
    // membership there ends, and with everyone's when the organization is
    // deleted; the organizations module raises both events.
    MembershipEndedDomainEventHandler,
    OrganizationDeletedDomainEventHandler,
  ],
  exports: [API_TOKEN_REPOSITORY, ApiTokenMapper, TypeOrmModule],
})
export class ApiTokensModule {}
