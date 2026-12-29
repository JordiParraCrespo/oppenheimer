import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { HostsModule } from '../../../hosts/hosts.module';
import { LinksModule } from '../../../links/links.module';
import { SessionsModule } from '../../sessions.module';
import { IssueSessionPreviewCommandHandler } from './commands/issue-session-preview/issue-session-preview.command-handler';
import { IssueSessionPreviewHttpController } from './commands/issue-session-preview/issue-session-preview.http.controller';
import { RelaySessionPortsAdapter } from './infrastructure/relay-session-ports.adapter';
import { SESSION_PORTS } from './previews.di-tokens';
import { FindSessionPortsHttpController } from './queries/find-session-ports/find-session-ports.http.controller';
import { FindSessionPortsQueryHandler } from './queries/find-session-ports/find-session-ports.query-handler';

/** What the Browser tab opens: the ports a session listens on, and a ticket to one of them. */
@Module({
  imports: [
    CqrsModule,
    // `HOST_ACCESS`: whether the caller may still use the session's host.
    HostsModule,
    // The runner link that the ports are asked over.
    LinksModule,
    // The parent: the session, and the attach ticket. It never imports this module.
    SessionsModule,
  ],
  controllers: [FindSessionPortsHttpController, IssueSessionPreviewHttpController],
  providers: [
    FindSessionPortsQueryHandler,
    IssueSessionPreviewCommandHandler,
    { provide: SESSION_PORTS, useClass: RelaySessionPortsAdapter },
  ],
})
export class PreviewsModule {}
