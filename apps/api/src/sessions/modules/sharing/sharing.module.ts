import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HostsModule } from '../../../hosts/hosts.module';
import { SessionsModule } from '../../sessions.module';
import { SessionShareAccessResolver } from './application/session-share-access.resolver';
import { SessionShareAdmissionResolver } from './application/session-share-admission.resolver';
import { IssueSharedAttachTicketCommandHandler } from './commands/issue-shared-attach-ticket/issue-shared-attach-ticket.command-handler';
import { IssueSharedAttachTicketHttpController } from './commands/issue-shared-attach-ticket/issue-shared-attach-ticket.http.controller';
import { PutSessionShareCommandHandler } from './commands/put-session-share/put-session-share.command-handler';
import { PutSessionShareHttpController } from './commands/put-session-share/put-session-share.http.controller';
import { SetSessionSharePeopleCommandHandler } from './commands/set-session-share-people/set-session-share-people.command-handler';
import { SetSessionSharePeopleHttpController } from './commands/set-session-share-people/set-session-share-people.http.controller';
import { StopSessionShareCommandHandler } from './commands/stop-session-share/stop-session-share.command-handler';
import { StopSessionShareHttpController } from './commands/stop-session-share/stop-session-share.http.controller';
import { SessionShareMapper } from './database/session-share.mapper';
import { SessionShareOrmEntity } from './database/session-share.orm-entity';
import { SessionShareRepository } from './database/session-share.repository';
import { SessionShareResponseMapper } from './dtos/session-share-response.mapper';
import { FindSessionShareHttpController } from './queries/find-session-share/find-session-share.http.controller';
import { FindSessionShareQueryHandler } from './queries/find-session-share/find-session-share.query-handler';
import { FindSharedSessionHttpController } from './queries/find-shared-session/find-shared-session.http.controller';
import { FindSharedSessionQueryHandler } from './queries/find-shared-session/find-shared-session.query-handler';
import { SESSION_SHARE_ADMISSION, SESSION_SHARE_REPOSITORY } from './sharing.di-tokens';

/** A session's terminal, open to a guest at an address: who may open it, and until when. */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([SessionShareOrmEntity]),
    // `HOST_ACCESS`: whether the person sharing may still use the session's host.
    HostsModule,
    // The parent: the session, and the attach ticket. It never imports this module.
    SessionsModule,
  ],
  controllers: [
    IssueSharedAttachTicketHttpController,
    PutSessionShareHttpController,
    SetSessionSharePeopleHttpController,
    StopSessionShareHttpController,
    FindSessionShareHttpController,
    FindSharedSessionHttpController,
  ],
  providers: [
    IssueSharedAttachTicketCommandHandler,
    PutSessionShareCommandHandler,
    SetSessionSharePeopleCommandHandler,
    StopSessionShareCommandHandler,
    FindSessionShareQueryHandler,
    FindSharedSessionQueryHandler,
    SessionShareAccessResolver,
    SessionShareMapper,
    SessionShareResponseMapper,
    { provide: SESSION_SHARE_REPOSITORY, useClass: SessionShareRepository },
    { provide: SESSION_SHARE_ADMISSION, useClass: SessionShareAdmissionResolver },
  ],
  // `relay/` asks it for as long as a guest's terminal is open.
  exports: [SESSION_SHARE_ADMISSION],
})
export class SharingModule {}
