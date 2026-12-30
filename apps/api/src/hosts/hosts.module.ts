import { Module, type Provider, type Type } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { AuthModule } from '../auth/auth.module';
import { LinksModule } from '../links/links.module';
import { ProfileModule } from '../profile/profile.module';
import { QueueModule } from '../queue/queue.module';
import { UsersModule } from '../users/user.module';
import { HostAccessResolver } from './application/access/host-access.resolver';
import { HostClaudeAccountsResolver } from './application/claude-accounts/host-claude-accounts.resolver';
import { HostAssertionResolver } from './application/credentials/host-assertion.resolver';
import { HostCredentialResolver } from './application/credentials/host-credential.resolver';
import { HostKeyResolver } from './application/credentials/host-key.resolver';
import { DesktopTicketFactory } from './application/desktop/desktop-ticket.factory';
import { ClaudeRemoteControlChangedDomainEventHandler } from './application/event-handlers/claude-remote-control-changed.domain-event-handler';
import { HostNetworkChangedDomainEventHandler } from './application/event-handlers/host-network-changed.domain-event-handler';
import { HostRegisteredDomainEventHandler } from './application/event-handlers/host-registered.domain-event-handler';
import { PasswordResetUnpairsHostsDomainEventHandler } from './application/event-handlers/password-reset.domain-event-handler';
import { HostReadResolver } from './application/overview/host-read.resolver';
import type { HostUsagePort } from './application/overview/host-usage.port';
import { HostUsageRegistry } from './application/overview/host-usage.registry';
import { HostPresenceResolver } from './application/presence/host-presence.resolver';
import { HostVitalsResolver } from './application/presence/host-vitals.resolver';
import { HostRemoteControlResolver } from './application/settings/host-remote-control.resolver';
import { HostAccountErasure } from './application/unpairing/host-account-erasure.resolver';
import { CollectSessionImageCommandHandler } from './commands/collect-session-image/collect-session-image.command-handler';
import { CollectSessionImageHttpController } from './commands/collect-session-image/collect-session-image.http.controller';
import { IssueDesktopTicketCommandHandler } from './commands/issue-desktop-ticket/issue-desktop-ticket.command-handler';
import { IssueDesktopTicketHttpController } from './commands/issue-desktop-ticket/issue-desktop-ticket.http.controller';
import { MintPairingTokenCommandHandler } from './commands/mint-pairing-token/mint-pairing-token.command-handler';
import { MintPairingTokenHttpController } from './commands/mint-pairing-token/mint-pairing-token.http.controller';
import { RegisterHostCommandHandler } from './commands/register-host/register-host.command-handler';
import { RegisterHostHttpController } from './commands/register-host/register-host.http.controller';
import { RenameHostCommandHandler } from './commands/rename-host/rename-host.command-handler';
import { RenameHostHttpController } from './commands/rename-host/rename-host.http.controller';
import { RevokePairingTokenCommandHandler } from './commands/revoke-pairing-token/revoke-pairing-token.command-handler';
import { RevokePairingTokenHttpController } from './commands/revoke-pairing-token/revoke-pairing-token.http.controller';
import { UninstallHostCommandHandler } from './commands/uninstall-host/uninstall-host.command-handler';
import { UninstallHostHttpController } from './commands/uninstall-host/uninstall-host.http.controller';
import { UnpairHostCommandHandler } from './commands/unpair-host/unpair-host.command-handler';
import { UnpairHostHttpController } from './commands/unpair-host/unpair-host.http.controller';
import { UpdateHostRunnerCommandHandler } from './commands/update-host-runner/update-host-runner.command-handler';
import { UpdateHostRunnerHttpController } from './commands/update-host-runner/update-host-runner.http.controller';
import { WipeHostHttpController } from './commands/wipe-host/wipe-host.http.controller';
import { HostMapper } from './database/host.mapper';
import { HostOrmEntity } from './database/host.orm-entity';
import { HostRepository } from './database/host.repository';
import { HostEventOrmEntity } from './database/host-event.orm-entity';
import { HostInventoryOrmEntity } from './database/host-inventory.orm-entity';
import { HostMetadataRepository } from './database/host-metadata.repository';
import { HostNetworkOrmEntity } from './database/host-network.orm-entity';
import { HostPairingTokenMapper } from './database/host-pairing-token.mapper';
import { HostPairingTokenOrmEntity } from './database/host-pairing-token.orm-entity';
import { HostPairingTokenRepository } from './database/host-pairing-token.repository';
import { HostPresenceOrmEntity } from './database/host-presence.orm-entity';
import { HostPairingTokenResponseMapper } from './dtos/host-pairing-token-response.mapper';
import { HostResponseMapper } from './dtos/host-response.mapper';
import { HostPrincipalGuard } from './guards/host-principal.guard';
import {
  HOST_ACCESS,
  HOST_ASSERTION,
  HOST_CLAUDE_ACCOUNTS,
  HOST_DIAGNOSIS,
  HOST_KEY,
  HOST_METADATA_REPOSITORY,
  HOST_PAIRING_TOKEN_REPOSITORY,
  HOST_PRESENCE,
  HOST_REMOTE_CONTROL,
  HOST_REPOSITORY,
  HOST_SETTINGS,
  HOST_VITALS,
  IP_GEOLOCATION,
  LEGACY_REPLAY_MARKER,
} from './hosts.di-tokens';
import { HostResource } from './hosts.resource';
import { DbipGeolocationAdapter } from './infrastructure/dbip-geolocation.adapter';
import { HostRetentionProcessor } from './infrastructure/host-retention.processor';
import { RedisLegacyReplayMarker } from './infrastructure/redis-legacy-replay-marker.adapter';
import { RelayHostDiagnosisAdapter } from './infrastructure/relay-host-diagnosis.adapter';
import { RelayHostSettingsAdapter } from './infrastructure/relay-host-settings.adapter';
import { RunnerReleaseConfig } from './infrastructure/runner-release.config';
import { FindHostHttpController } from './queries/find-host/find-host.http.controller';
import { FindHostQueryHandler } from './queries/find-host/find-host.query-handler';
import { FindHostDiagnosisHttpController } from './queries/find-host-diagnosis/find-host-diagnosis.http.controller';
import { FindHostDiagnosisQueryHandler } from './queries/find-host-diagnosis/find-host-diagnosis.query-handler';
import { FindHostTimelineHttpController } from './queries/find-host-timeline/find-host-timeline.http.controller';
import { FindHostTimelineQueryHandler } from './queries/find-host-timeline/find-host-timeline.query-handler';
import { FindHostsHttpController } from './queries/find-hosts/find-hosts.http.controller';
import { FindHostsQueryHandler } from './queries/find-hosts/find-hosts.query-handler';
import { FindHostsPageHttpController } from './queries/find-hosts-page/find-hosts-page.http.controller';
import { FindHostsPageQueryHandler } from './queries/find-hosts-page/find-hosts-page.query-handler';
import { FindPairingTokenHttpController } from './queries/find-pairing-token/find-pairing-token.http.controller';
import { FindPairingTokenQueryHandler } from './queries/find-pairing-token/find-pairing-token.query-handler';
import { FindPairingTokensHttpController } from './queries/find-pairing-tokens/find-pairing-tokens.http.controller';
import { FindPairingTokensQueryHandler } from './queries/find-pairing-tokens/find-pairing-tokens.query-handler';
import { FindPairingTokensPageHttpController } from './queries/find-pairing-tokens-page/find-pairing-tokens-page.http.controller';
import { FindPairingTokensPageQueryHandler } from './queries/find-pairing-tokens-page/find-pairing-tokens-page.query-handler';

/**
 * Registration order matters: every static path has to be registered before
 * `:id`, or `GET /hosts/pairing` is answered by the host detail route with
 * "pairing" as an id, and `DELETE /hosts/self` by the console's unpair.
 */
const httpControllers = [
  FindHostsHttpController,
  FindHostsPageHttpController,
  FindPairingTokensHttpController,
  FindPairingTokensPageHttpController,
  FindPairingTokenHttpController,
  MintPairingTokenHttpController,
  RevokePairingTokenHttpController,
  RegisterHostHttpController,
  UninstallHostHttpController,
  CollectSessionImageHttpController,
  FindHostHttpController,
  FindHostTimelineHttpController,
  FindHostDiagnosisHttpController,
  RenameHostHttpController,
  IssueDesktopTicketHttpController,
  UnpairHostHttpController,
  WipeHostHttpController,
  UpdateHostRunnerHttpController,
];

const commandHandlers: Provider[] = [
  MintPairingTokenCommandHandler,
  RevokePairingTokenCommandHandler,
  RegisterHostCommandHandler,
  RenameHostCommandHandler,
  IssueDesktopTicketCommandHandler,
  UnpairHostCommandHandler,
  UninstallHostCommandHandler,
  CollectSessionImageCommandHandler,
  UpdateHostRunnerCommandHandler,
];

const queryHandlers: Provider[] = [
  FindHostsQueryHandler,
  FindHostsPageQueryHandler,
  FindHostQueryHandler,
  FindPairingTokensQueryHandler,
  FindPairingTokensPageQueryHandler,
  FindPairingTokenQueryHandler,
  FindHostTimelineQueryHandler,
  FindHostDiagnosisQueryHandler,
];

const mappers: Provider[] = [
  HostMapper,
  HostResponseMapper,
  HostPairingTokenMapper,
  HostPairingTokenResponseMapper,
];

const repositories: Provider[] = [
  { provide: HOST_REPOSITORY, useClass: HostRepository },
  { provide: HOST_PAIRING_TOKEN_REPOSITORY, useClass: HostPairingTokenRepository },
  // One instance behind both the port and the class: the host repository
  // writes the timeline inside its own transactions through the class.
  HostMetadataRepository,
  { provide: HOST_METADATA_REPOSITORY, useExisting: HostMetadataRepository },
  { provide: IP_GEOLOCATION, useClass: DbipGeolocationAdapter },
  // TODO(remove after #162 has been live once): replay markers burned before
  // the cache prefixed its keys. See `LegacyReplayMarkerPort`.
  { provide: LEGACY_REPLAY_MARKER, useClass: RedisLegacyReplayMarker },
];

const resolvers: Provider[] = [
  { provide: HOST_ASSERTION, useClass: HostAssertionResolver },
  { provide: HOST_ACCESS, useClass: HostAccessResolver },
  { provide: HOST_CLAUDE_ACCOUNTS, useClass: HostClaudeAccountsResolver },
  { provide: HOST_PRESENCE, useClass: HostPresenceResolver },
  { provide: HOST_VITALS, useClass: HostVitalsResolver },
  { provide: HOST_KEY, useClass: HostKeyResolver },
  { provide: HOST_REMOTE_CONTROL, useClass: HostRemoteControlResolver },
  { provide: HOST_DIAGNOSIS, useClass: RelayHostDiagnosisAdapter },
  { provide: HOST_SETTINGS, useClass: RelayHostSettingsAdapter },
];

/**
 * The machines a person has paired, how they prove they are one of them, and what
 * each last reported about itself.
 *
 * A host's boot assertion is a credential kind this module **contributes** to the
 * auth kernel: `HostCredentialResolver` is built in this module's injector and
 * injects its `HOST_ASSERTION` port, so nothing here is `@Global`. `HostResource` is
 * the one resource registered with the authorization kernel, and it scopes pairing
 * tokens too (see `HostPairingTokenRepository`).
 */
@Module({
  imports: [
    CqrsModule,
    // The parked images a runner collects (`GET /hosts/self/images/{id}`), and
    // the link Update runner sends `host.update` down.
    LinksModule,
    TypeOrmModule.forFeature([
      HostOrmEntity,
      HostPairingTokenOrmEntity,
      HostInventoryOrmEntity,
      HostPresenceOrmEntity,
      HostNetworkOrmEntity,
      HostEventOrmEntity,
    ]),
    AuthzKernelModule.forFeature([HostResource]),
    // The owner's address for the new-host and new-network notices.
    UsersModule,
    // The owner's "Show sessions in the Claude app", sent to their hosts.
    ProfileModule,
    // The email queue the notices go out on, and the host-retention queue of
    // the daily purge of networks and timeline past their retention.
    QueueModule,
  ],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    ...mappers,
    ...repositories,
    ...resolvers,
    ...AuthModule.contributeCredentials([HostCredentialResolver]),
    ...UsersModule.contributeAccountErasure([HostAccountErasure]),
    RunnerReleaseConfig,
    DesktopTicketFactory,
    HostUsageRegistry,
    HostReadResolver,
    HostPrincipalGuard,
    HostRegisteredDomainEventHandler,
    HostNetworkChangedDomainEventHandler,
    ClaudeRemoteControlChangedDomainEventHandler,
    PasswordResetUnpairsHostsDomainEventHandler,
    HostRetentionProcessor,
  ],
  // The application ports, and nothing else. A consumer that could inject
  // the repository could skip `assertUsable` and read unpaired rows unscoped,
  // which is exactly the check the port exists to make unavoidable.
  //
  // `HostUsageRegistry` is the other half of that surface: what runs on a host
  // is contributed into it by the module that owns the work.
  exports: [
    HOST_ASSERTION,
    HOST_ACCESS,
    HOST_CLAUDE_ACCOUNTS,
    HOST_PRESENCE,
    HOST_VITALS,
    HOST_KEY,
    HOST_REMOTE_CONTROL,
    HOST_SETTINGS,
    HostUsageRegistry,
  ],
})
export class HostsModule {
  /**
   * The providers a module adds to say what is running on a host:
   * `providers: [...HostsModule.contributeUsage([SessionHostUsage])]`. Same shape and
   * reason as `ProjectsModule.contributeUsage`: built in the owning module's injector,
   * it injects that module's repository with nothing published application-wide, and
   * a module never imported contributes nothing.
   */
  static contributeUsage(usages: Type<HostUsagePort>[]): Provider[] {
    return [
      ...usages,
      {
        provide: Symbol('HOST_USAGE_CONTRIBUTION'),
        inject: [HostUsageRegistry, ...usages],
        useFactory: (registry: HostUsageRegistry, ...contributed: HostUsagePort[]) => {
          registry.registerAll(contributed);
          return contributed;
        },
      },
    ];
  }
}
