import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { GithubModule } from '../github/github.module';
import { HostsModule } from '../hosts/hosts.module';
import { LinksModule } from '../links/links.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { SharingModule } from '../sessions/modules/sharing/sharing.module';
import { SessionsModule } from '../sessions/sessions.module';
import { HostUnpairedDomainEventHandler } from './application/event-handlers/host-unpaired.domain-event-handler';
import { BotHomeLinkProcessor } from './infrastructure/bot-home-link.processor';
import { BrowserAttachGateway } from './infrastructure/browser-attach.gateway';
import { CredentialsProcessor } from './infrastructure/credentials.processor';
import { DesktopAttachGateway } from './infrastructure/desktop-attach.gateway';
import { PreviewProxyGateway } from './infrastructure/preview-proxy.gateway';
import { RelayEventsProcessor } from './infrastructure/relay-events.processor';
import { RelayUpgradeGateway } from './infrastructure/relay-upgrade.gateway';
import { RunnerLinkGateway } from './infrastructure/runner-link.gateway';
import { SessionSpawnProcessor } from './infrastructure/session-spawn.processor';
import { TelegramLinkProcessor } from './infrastructure/telegram-link.processor';
import { WhatsappLinkProcessor } from './infrastructure/whatsapp-link.processor';

/**
 * Relay: the two sockets between runners and browsers.
 * `GET /api/v1/relay/runner` is the multiplexed link a runner dials with its boot
 * assertion; `GET /api/v1/relay/attach` the unmultiplexed socket a browser opens with
 * an attach ticket. `links/` sits between them as the registry of reachable hosts,
 * which `sessions/` dispatches through, so this module imports `sessions/` and never
 * the reverse. It sees other modules only through their published ports, never
 * their tables.
 */
@Module({
  imports: [
    CqrsModule,
    LinksModule,
    SessionsModule,
    SharingModule,
    HostsModule,
    GithubModule,
    OrganizationsModule,
  ],
  providers: [
    RelayEventsProcessor,
    CredentialsProcessor,
    SessionSpawnProcessor,
    WhatsappLinkProcessor,
    TelegramLinkProcessor,
    BotHomeLinkProcessor,
    RunnerLinkGateway,
    BrowserAttachGateway,
    DesktopAttachGateway,
    PreviewProxyGateway,
    RelayUpgradeGateway,
    HostUnpairedDomainEventHandler,
  ],
})
export class RelayModule {}
