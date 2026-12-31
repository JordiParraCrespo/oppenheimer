import { Module, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { configKeySealer } from '@oppenheimer/backend-core';
import { sealingKeyBytes } from '../config/sealing-key';
import { InboundEventsModule } from '../inbound-events/inbound-events.module';
import { QueueModule } from '../queue/queue.module';
import { GmailCallResolver } from './application/gmail-call.resolver';
import { GmailConnectStateResolver } from './application/gmail-connect-state.resolver';
import { MailComposeResolver } from './application/mail-compose.resolver';
import { MailTrackResolver } from './application/mail-track.resolver';
import { MailWatchResolver } from './application/mail-watch.resolver';
import { CancelScheduledMailCommandHandler } from './commands/cancel-scheduled-mail/cancel-scheduled-mail.command-handler';
import { CancelScheduledMailHttpController } from './commands/cancel-scheduled-mail/cancel-scheduled-mail.http.controller';
import { ConnectGmailCommandHandler } from './commands/connect-gmail/connect-gmail.command-handler';
import { ConnectGmailHttpController } from './commands/connect-gmail/connect-gmail.http.controller';
import { CreateMailDraftCommandHandler } from './commands/create-mail-draft/create-mail-draft.command-handler';
import { CreateMailLabelCommandHandler } from './commands/create-mail-label/create-mail-label.command-handler';
import { DeleteMailDraftCommandHandler } from './commands/delete-mail-draft/delete-mail-draft.command-handler';
import { OrganizeMailCommandHandler } from './commands/organize-mail/organize-mail.command-handler';
import { PollWatchedMailCommandHandler } from './commands/poll-watched-mail/poll-watched-mail.command-handler';
import { RemoveGmailConnectionCommandHandler } from './commands/remove-gmail-connection/remove-gmail-connection.command-handler';
import { RemoveGmailConnectionHttpController } from './commands/remove-gmail-connection/remove-gmail-connection.http.controller';
import { ScheduleMailCommandHandler } from './commands/schedule-mail/schedule-mail.command-handler';
import { SendDueMailCommandHandler } from './commands/send-due-mail/send-due-mail.command-handler';
import { SendMailCommandHandler } from './commands/send-mail/send-mail.command-handler';
import { StartGmailConnectionCommandHandler } from './commands/start-gmail-connection/start-gmail-connection.command-handler';
import { StartGmailConnectionHttpController } from './commands/start-gmail-connection/start-gmail-connection.http.controller';
import { TrashMailCommandHandler } from './commands/trash-mail/trash-mail.command-handler';
import { UpdateGmailConnectionCommandHandler } from './commands/update-gmail-connection/update-gmail-connection.command-handler';
import { UpdateGmailConnectionHttpController } from './commands/update-gmail-connection/update-gmail-connection.http.controller';
import { UpdateMailDraftCommandHandler } from './commands/update-mail-draft/update-mail-draft.command-handler';
import { GmailConnectionMapper } from './database/gmail-connection.mapper';
import { GmailConnectionOrmEntity } from './database/gmail-connection.orm-entity';
import { GmailConnectionRepository } from './database/gmail-connection.repository';
import { GmailWatchCheckOrmEntity } from './database/gmail-watch-check.orm-entity';
import { MailSendMapper } from './database/mail-send.mapper';
import { MailSendOrmEntity } from './database/mail-send.orm-entity';
import { MailSendRepository } from './database/mail-send.repository';
import { MailWatchStateMapper } from './database/mail-watch-state.mapper';
import { MailWatchStateOrmEntity } from './database/mail-watch-state.orm-entity';
import { MailWatchStateRepository } from './database/mail-watch-state.repository';
import { GmailConnectionResponseMapper } from './dtos/gmail-connection-response.mapper';
import { MailSendResponseMapper } from './dtos/mail-send-response.mapper';
import { DocumentAttachmentReaderAdapter } from './infrastructure/document-attachment-reader.adapter';
import { GmailGateway } from './infrastructure/gmail.gateway';
import { GmailEventSource } from './infrastructure/gmail-event-source.adapter';
import { MailMinuteProcessor } from './infrastructure/mail-minute.processor';
import {
  ATTACHMENT_READER,
  GMAIL_CONNECTION_REPOSITORY,
  GMAIL_PROVIDER,
  MAIL_SEND_REPOSITORY,
  MAIL_TOKEN_SEALER,
  MAIL_WATCH_STATE_REPOSITORY,
} from './mail.di-tokens';
import { MailResource } from './mail.resource';
import { FindGmailAccountsQueryHandler } from './queries/find-gmail-accounts/find-gmail-accounts.query-handler';
import { FindGmailConnectionQueryHandler } from './queries/find-gmail-connection/find-gmail-connection.query-handler';
import { FindGmailConnectionsHttpController } from './queries/find-gmail-connections/find-gmail-connections.http.controller';
import { FindGmailConnectionsQueryHandler } from './queries/find-gmail-connections/find-gmail-connections.query-handler';
import { FindMailDraftsQueryHandler } from './queries/find-mail-drafts/find-mail-drafts.query-handler';
import { FindMailLabelsQueryHandler } from './queries/find-mail-labels/find-mail-labels.query-handler';
import { FindScheduledMailHttpController } from './queries/find-scheduled-mail/find-scheduled-mail.http.controller';
import { FindScheduledMailQueryHandler } from './queries/find-scheduled-mail/find-scheduled-mail.query-handler';
import { FindSentMailQueryHandler } from './queries/find-sent-mail/find-sent-mail.query-handler';
import { PlanMailQueryHandler } from './queries/plan-mail/plan-mail.query-handler';
import { PlanMailDraftQueryHandler } from './queries/plan-mail-draft/plan-mail-draft.query-handler';
import { ReadMailAttachmentQueryHandler } from './queries/read-mail-attachment/read-mail-attachment.query-handler';
import { ReadMailThreadQueryHandler } from './queries/read-mail-thread/read-mail-thread.query-handler';
import { SearchMailQueryHandler } from './queries/search-mail/search-mail.query-handler';

const httpControllers = [
  FindGmailConnectionsHttpController,
  StartGmailConnectionHttpController,
  ConnectGmailHttpController,
  UpdateGmailConnectionHttpController,
  RemoveGmailConnectionHttpController,
  FindScheduledMailHttpController,
  CancelScheduledMailHttpController,
];

const commandHandlers: Provider[] = [
  StartGmailConnectionCommandHandler,
  ConnectGmailCommandHandler,
  UpdateGmailConnectionCommandHandler,
  RemoveGmailConnectionCommandHandler,
  CreateMailDraftCommandHandler,
  UpdateMailDraftCommandHandler,
  DeleteMailDraftCommandHandler,
  OrganizeMailCommandHandler,
  TrashMailCommandHandler,
  CreateMailLabelCommandHandler,
  ScheduleMailCommandHandler,
  CancelScheduledMailCommandHandler,
  SendDueMailCommandHandler,
  PollWatchedMailCommandHandler,
  SendMailCommandHandler,
];

/**
 * The reads a bot's mail tools dispatch (`bots-chat`'s `BotMailToolsFactory`):
 * no route reaches them, so a mailbox is read only by its owner's bots.
 */
const queryHandlers: Provider[] = [
  FindScheduledMailQueryHandler,
  FindGmailAccountsQueryHandler,
  FindGmailConnectionQueryHandler,
  FindGmailConnectionsQueryHandler,
  SearchMailQueryHandler,
  ReadMailThreadQueryHandler,
  FindMailLabelsQueryHandler,
  FindMailDraftsQueryHandler,
  ReadMailAttachmentQueryHandler,
  PlanMailQueryHandler,
  PlanMailDraftQueryHandler,
  FindSentMailQueryHandler,
];

/**
 * Mail: a person's own Gmail accounts, up to
 * five, connected with a grant of their own and worked by their bots. Nothing
 * of a mailbox is stored: every read goes to Gmail when a bot asks.
 */
@Module({
  imports: [
    CqrsModule,
    QueueModule,
    TypeOrmModule.forFeature([
      GmailConnectionOrmEntity,
      GmailWatchCheckOrmEntity,
      MailSendOrmEntity,
      MailWatchStateOrmEntity,
    ]),
    AuthzKernelModule.forFeature([MailResource]),
    InboundEventsModule,
  ],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    GmailConnectionMapper,
    GmailConnectionResponseMapper,
    GmailConnectStateResolver,
    GmailCallResolver,
    MailComposeResolver,
    MailWatchResolver,
    MailTrackResolver,
    MailWatchStateMapper,
    MailSendMapper,
    MailSendResponseMapper,
    MailMinuteProcessor,
    ...InboundEventsModule.contributeSources([GmailEventSource]),
    { provide: MAIL_SEND_REPOSITORY, useClass: MailSendRepository },
    { provide: MAIL_WATCH_STATE_REPOSITORY, useClass: MailWatchStateRepository },
    { provide: GMAIL_CONNECTION_REPOSITORY, useClass: GmailConnectionRepository },
    { provide: GMAIL_PROVIDER, useClass: GmailGateway },
    configKeySealer(MAIL_TOKEN_SEALER, {
      configKey: 'mail.tokenKey',
      envName: 'MAIL_TOKEN_KEY',
      keyOf: sealingKeyBytes,
    }),
    { provide: ATTACHMENT_READER, useClass: DocumentAttachmentReaderAdapter },
  ],
})
export class MailModule {}
