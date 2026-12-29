import { Module, type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { BotsModule } from '../bots/bots.module';
import { CloudAgentsModule } from '../cloud-agents/cloud-agents.module';
import { GithubModule } from '../github/github.module';
import { HostsModule } from '../hosts/hosts.module';
import { LinksModule } from '../links/links.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { ProjectsModule } from '../projects/projects.module';
import { QueueModule } from '../queue/queue.module';
import { UsersModule } from '../users/user.module';
import { SessionInteractionResolver } from './application/activity/session-interaction.resolver';
import { CloudAttachmentsResolver } from './application/cloud/cloud-attachments.resolver';
import { CloudFollowUpResolver } from './application/cloud/cloud-follow-up.resolver';
import { CloudSessionSyncResolver } from './application/cloud/cloud-session-sync.resolver';
import { CloudTaskFactory } from './application/cloud/cloud-task.factory';
import { GithubPullWakesDomainEventHandler } from './application/event-handlers/github-pull-wakes.domain-event-handler';
import { HostUnpairedStopsSessionsDomainEventHandler } from './application/event-handlers/host-unpaired.domain-event-handler';
import { HostUnpairedClosesSessionsDomainEventHandler } from './application/event-handlers/host-unpaired-wipe.domain-event-handler';
import { SessionCloudActivityDomainEventHandler } from './application/event-handlers/session-cloud-activity.domain-event-handler';
import { SessionIdleCheckScheduledDomainEventHandler } from './application/event-handlers/session-idle-check-scheduled.domain-event-handler';
import { SessionTerminalMatchedDomainEventHandler } from './application/event-handlers/session-terminal-matched.domain-event-handler';
import { SessionWakeRequestedDomainEventHandler } from './application/event-handlers/session-wake-requested.domain-event-handler';
import { RepositoryTokenFactory } from './application/launch/repository-token.factory';
import { SessionAttachmentsResolver } from './application/launch/session-attachments.resolver';
import { SessionLaunchSpecFactory } from './application/launch/session-launch.factory';
import { SessionLaunchCredentials } from './application/launch/session-launch-credentials.resolver';
import { SessionPlanFactory } from './application/launch/session-plan.factory';
import { SessionSpawnResolver } from './application/launch/session-spawn.resolver';
import { SessionConversationResolver } from './application/naming/session-conversation.resolver';
import { SessionNamingResolver } from './application/naming/session-naming.resolver';
import { RecordSessionEventsResolver } from './application/runner-events/record-session-events.resolver';
import { SessionReconciliationResolver } from './application/runner-events/session-reconciliation.resolver';
import { SessionAccountErasure } from './application/session-account-erasure.resolver';
import { SessionAccountHold } from './application/session-account-hold.resolver';
import { SessionLoaderResolver } from './application/session-loader.resolver';
import { SessionLookupResolver } from './application/session-lookup.resolver';
import { SessionOwnerGithubResolver } from './application/session-owner-github.resolver';
import { SessionResponseFactory } from './application/session-response.factory';
import { SessionShareAccessResolver } from './application/sharing/session-share-access.resolver';
import { AttachTicketFactory } from './application/terminal/attach-ticket.factory';
import { SessionPromptTyperResolver } from './application/terminal/session-prompt-typer.resolver';
import { SessionHostUsage } from './application/usage/session-host-usage.resolver';
import { SessionProjectUsage } from './application/usage/session-project-usage.resolver';
import { AcknowledgeSessionReportCommandHandler } from './commands/acknowledge-session-report/acknowledge-session-report.command-handler';
import { AcknowledgeSessionReportHttpController } from './commands/acknowledge-session-report/acknowledge-session-report.http.controller';
import { AddCheckoutCommandHandler } from './commands/add-checkout/add-checkout.command-handler';
import { AddCheckoutHttpController } from './commands/add-checkout/add-checkout.http.controller';
import { AnswerSessionDecisionCommandHandler } from './commands/answer-session-decision/answer-session-decision.command-handler';
import { AnswerSessionDecisionHttpController } from './commands/answer-session-decision/answer-session-decision.http.controller';
import { AppendCloudTranscriptCommandHandler } from './commands/append-cloud-transcript/append-cloud-transcript.command-handler';
import { AppendCloudTranscriptHttpController } from './commands/append-cloud-transcript/append-cloud-transcript.http.controller';
import { CheckSessionIdleCommandHandler } from './commands/check-session-idle/check-session-idle.command-handler';
import { ClaimCloudRepliesCommandHandler } from './commands/claim-cloud-replies/claim-cloud-replies.command-handler';
import { ClaimCloudRepliesHttpController } from './commands/claim-cloud-replies/claim-cloud-replies.http.controller';
import { CloseSessionCommandHandler } from './commands/close-session/close-session.command-handler';
import { CloseSessionHttpController } from './commands/close-session/close-session.http.controller';
import { CloseSessionWindowCommandHandler } from './commands/close-session-window/close-session-window.command-handler';
import { CloseSessionWindowHttpController } from './commands/close-session-window/close-session-window.http.controller';
import { CollectCloudReplyCommandHandler } from './commands/collect-cloud-reply/collect-cloud-reply.command-handler';
import { CollectCloudReplyHttpController } from './commands/collect-cloud-reply/collect-cloud-reply.http.controller';
import { ConfirmCloudReplyCommandHandler } from './commands/confirm-cloud-reply/confirm-cloud-reply.command-handler';
import { ConfirmCloudReplyHttpController } from './commands/confirm-cloud-reply/confirm-cloud-reply.http.controller';
import { CreateSessionCommandHandler } from './commands/create-session/create-session.command-handler';
import { CreateSessionHttpController } from './commands/create-session/create-session.http.controller';
import { DeliverSessionWakeCommandHandler } from './commands/deliver-session-wake/deliver-session-wake.command-handler';
import { DriveSessionTerminalCommandHandler } from './commands/drive-session-terminal/drive-session-terminal.command-handler';
import { IssueAttachTicketCommandHandler } from './commands/issue-attach-ticket/issue-attach-ticket.command-handler';
import { IssueAttachTicketHttpController } from './commands/issue-attach-ticket/issue-attach-ticket.http.controller';
import { IssueSessionPreviewCommandHandler } from './commands/issue-session-preview/issue-session-preview.command-handler';
import { IssueSessionPreviewHttpController } from './commands/issue-session-preview/issue-session-preview.http.controller';
import { IssueSharedAttachTicketCommandHandler } from './commands/issue-shared-attach-ticket/issue-shared-attach-ticket.command-handler';
import { IssueSharedAttachTicketHttpController } from './commands/issue-shared-attach-ticket/issue-shared-attach-ticket.http.controller';
import { MoveSessionCommandHandler } from './commands/move-session/move-session.command-handler';
import { MoveSessionHttpController } from './commands/move-session/move-session.http.controller';
import { OpenSessionWindowCommandHandler } from './commands/open-session-window/open-session-window.command-handler';
import { OpenSessionWindowHttpController } from './commands/open-session-window/open-session-window.http.controller';
import { PasteSessionImageCommandHandler } from './commands/paste-session-image/paste-session-image.command-handler';
import { PasteSessionImageHttpController } from './commands/paste-session-image/paste-session-image.http.controller';
import { PrepareSessionCommandHandler } from './commands/prepare-session/prepare-session.command-handler';
import { PrepareSessionHttpController } from './commands/prepare-session/prepare-session.http.controller';
import { PutSessionShareCommandHandler } from './commands/put-session-share/put-session-share.command-handler';
import { PutSessionShareHttpController } from './commands/put-session-share/put-session-share.http.controller';
import { RecordCloudEventsCommandHandler } from './commands/record-cloud-events/record-cloud-events.command-handler';
import { RecordCloudEventsHttpController } from './commands/record-cloud-events/record-cloud-events.http.controller';
import { RecordCloudStatusCommandHandler } from './commands/record-cloud-status/record-cloud-status.command-handler';
import { RecordCloudStatusHttpController } from './commands/record-cloud-status/record-cloud-status.http.controller';
import { RecordSessionAttentionCommandHandler } from './commands/record-session-attention/record-session-attention.command-handler';
import { RecordSessionAttentionHttpController } from './commands/record-session-attention/record-session-attention.http.controller';
import { RecordSessionEventsCommandHandler } from './commands/record-session-events/record-session-events.command-handler';
import { ReleaseCloudReplyCommandHandler } from './commands/release-cloud-reply/release-cloud-reply.command-handler';
import { ReleaseCloudReplyHttpController } from './commands/release-cloud-reply/release-cloud-reply.http.controller';
import { RemoveCheckoutCommandHandler } from './commands/remove-checkout/remove-checkout.command-handler';
import { RemoveCheckoutHttpController } from './commands/remove-checkout/remove-checkout.http.controller';
import { RenameSessionCommandHandler } from './commands/rename-session/rename-session.command-handler';
import { RenameSessionHttpController } from './commands/rename-session/rename-session.http.controller';
import { RestartSessionCommandHandler } from './commands/restart-session/restart-session.command-handler';
import { RestartSessionHttpController } from './commands/restart-session/restart-session.http.controller';
import { RetrySessionCommandHandler } from './commands/retry-session/retry-session.command-handler';
import { RetrySessionHttpController } from './commands/retry-session/retry-session.http.controller';
import { RunHostCommandCommandHandler } from './commands/run-host-command/run-host-command.command-handler';
import { SendCloudReplyCommandHandler } from './commands/send-cloud-reply/send-cloud-reply.command-handler';
import { SendCloudReplyHttpController } from './commands/send-cloud-reply/send-cloud-reply.http.controller';
import { SendSessionPromptCommandHandler } from './commands/send-session-prompt/send-session-prompt.command-handler';
import { SendSessionPromptHttpController } from './commands/send-session-prompt/send-session-prompt.http.controller';
import { SetHostSettingsCommandHandler } from './commands/set-host-settings/set-host-settings.command-handler';
import { SetSessionMuteCommandHandler } from './commands/set-session-mute/set-session-mute.command-handler';
import { SetSessionMuteHttpController } from './commands/set-session-mute/set-session-mute.http.controller';
import { SetSessionSharePeopleCommandHandler } from './commands/set-session-share-people/set-session-share-people.command-handler';
import { SetSessionSharePeopleHttpController } from './commands/set-session-share-people/set-session-share-people.http.controller';
import { SetSessionVisibilityCommandHandler } from './commands/set-session-visibility/set-session-visibility.command-handler';
import { SetSessionVisibilityHttpController } from './commands/set-session-visibility/set-session-visibility.http.controller';
import { StartCloudSessionCommandHandler } from './commands/start-cloud-session/start-cloud-session.command-handler';
import { StartCloudSessionHttpController } from './commands/start-cloud-session/start-cloud-session.http.controller';
import { StopSessionCommandHandler } from './commands/stop-session/stop-session.command-handler';
import { StopSessionHttpController } from './commands/stop-session/stop-session.http.controller';
import { StopSessionShareCommandHandler } from './commands/stop-session-share/stop-session-share.command-handler';
import { StopSessionShareHttpController } from './commands/stop-session-share/stop-session-share.http.controller';
import { UnwatchSessionTerminalCommandHandler } from './commands/unwatch-session-terminal/unwatch-session-terminal.command-handler';
import { UpdateHostPreferencesCommandHandler } from './commands/update-host-preferences/update-host-preferences.command-handler';
import { UpdateHostPreferencesHttpController } from './commands/update-host-preferences/update-host-preferences.http.controller';
import { UploadSessionAttachmentCommandHandler } from './commands/upload-session-attachment/upload-session-attachment.command-handler';
import { UploadSessionAttachmentHttpController } from './commands/upload-session-attachment/upload-session-attachment.http.controller';
import { UseHostBrowserCommandHandler } from './commands/use-host-browser/use-host-browser.command-handler';
import { UseHostComputerCommandHandler } from './commands/use-host-computer/use-host-computer.command-handler';
import { WakeCloudSessionCommandHandler } from './commands/wake-cloud-session/wake-cloud-session.command-handler';
import { WatchSessionTerminalCommandHandler } from './commands/watch-session-terminal/watch-session-terminal.command-handler';
import { PlanLimitSampleOrmEntity } from './database/plan-limit-sample.orm-entity';
import { SessionAnalyticsRepository } from './database/session-analytics.repository';
import { SessionAttentionOrmEntity } from './database/session-attention.orm-entity';
import { SessionAttentionRepository } from './database/session-attention.repository';
import { SessionCheckoutOrmEntity } from './database/session-checkout.orm-entity';
import { SessionCloudChatRepository } from './database/session-cloud-chat.repository';
import { SessionCloudLineOrmEntity } from './database/session-cloud-line.orm-entity';
import { SessionCloudReplyOrmEntity } from './database/session-cloud-reply.orm-entity';
import { SessionCloudRunOrmEntity } from './database/session-cloud-run.orm-entity';
import { SessionMeterRepository } from './database/session-meter.repository';
import { SessionMuteOrmEntity } from './database/session-mute.orm-entity';
import { SessionMuteRepository } from './database/session-mute.repository';
import { SessionPullActivityRepository } from './database/session-pull-activity.repository';
import { SessionShareMapper } from './database/session-share.mapper';
import { SessionShareOrmEntity } from './database/session-share.orm-entity';
import { SessionShareRepository } from './database/session-share.repository';
import { SessionTerminalWatchMapper } from './database/session-terminal-watch.mapper';
import { SessionTerminalWatchOrmEntity } from './database/session-terminal-watch.orm-entity';
import { SessionTerminalWatchRepository } from './database/session-terminal-watch.repository';
import { SessionTokenUsageOrmEntity } from './database/session-token-usage.orm-entity';
import { SessionToolUsageOrmEntity } from './database/session-tool-usage.orm-entity';
import { SessionTurnOrmEntity } from './database/session-turn.orm-entity';
import { SessionUsageRepository } from './database/session-usage.repository';
import { WorkSessionMapper } from './database/work-session.mapper';
import { WorkSessionOrmEntity } from './database/work-session.orm-entity';
import { WorkSessionRepository } from './database/work-session.repository';
import { WorkSessionEventOrmEntity } from './database/work-session-event.orm-entity';
import { SessionShareResponseMapper } from './dtos/session-share-response.mapper';
import { WorkSessionResponseMapper } from './dtos/work-session-response.mapper';
import { CloudReplyWakesProcessor } from './infrastructure/cloud-reply-wakes.processor';
import { OutboxSessionIdleChecksAdapter } from './infrastructure/outbox-session-idle-checks.adapter';
import { OutboxSessionWakesAdapter } from './infrastructure/outbox-session-wakes.adapter';
import { RelayCloudSessionReplyAdapter } from './infrastructure/relay-cloud-session-reply.adapter';
import { RelayDispatchAdapter } from './infrastructure/relay-dispatch.adapter';
import { RelayHostBrowserAdapter } from './infrastructure/relay-host-browser.adapter';
import { RelayHostComputerAdapter } from './infrastructure/relay-host-computer.adapter';
import { RelayHostExecAdapter } from './infrastructure/relay-host-exec.adapter';
import { RelayHostFoldersAdapter } from './infrastructure/relay-host-folders.adapter';
import { RelaySessionChangesAdapter } from './infrastructure/relay-session-changes.adapter';
import { RelaySessionPortsAdapter } from './infrastructure/relay-session-ports.adapter';
import { RelaySessionSharedFilesAdapter } from './infrastructure/relay-session-shared-files.adapter';
import { RelaySessionTerminalAdapter } from './infrastructure/relay-session-terminal.adapter';
import { RelaySessionTranscriptAdapter } from './infrastructure/relay-session-transcript.adapter';
import { RelaySessionWindowsAdapter } from './infrastructure/relay-session-windows.adapter';
import { SessionIdleChecksProcessor } from './infrastructure/session-idle-checks.processor';
import { SessionWakesProcessor } from './infrastructure/session-wakes.processor';
import { StorageCloudFilesAdapter } from './infrastructure/storage-cloud-files.adapter';
import { FindBranchSessionBotsQueryHandler } from './queries/find-branch-session-bots/find-branch-session-bots.query-handler';
import { FindCloudChatHttpController } from './queries/find-cloud-chat/find-cloud-chat.http.controller';
import { FindCloudChatQueryHandler } from './queries/find-cloud-chat/find-cloud-chat.query-handler';
import { FindCloudFileHttpController } from './queries/find-cloud-file/find-cloud-file.http.controller';
import { FindCloudFileQueryHandler } from './queries/find-cloud-file/find-cloud-file.query-handler';
import { FindHostFoldersHttpController } from './queries/find-host-folders/find-host-folders.http.controller';
import { FindHostFoldersQueryHandler } from './queries/find-host-folders/find-host-folders.query-handler';
import { FindHostPreferencesHttpController } from './queries/find-host-preferences/find-host-preferences.http.controller';
import { FindHostPreferencesQueryHandler } from './queries/find-host-preferences/find-host-preferences.query-handler';
import { FindLatestSessionEventsQueryHandler } from './queries/find-latest-session-events/find-latest-session-events.query-handler';
import { FindSessionHttpController } from './queries/find-session/find-session.http.controller';
import { FindSessionQueryHandler } from './queries/find-session/find-session.query-handler';
import { FindSessionChangesHttpController } from './queries/find-session-changes/find-session-changes.http.controller';
import { FindSessionChangesQueryHandler } from './queries/find-session-changes/find-session-changes.query-handler';
import { FindSessionEventsHttpController } from './queries/find-session-events/find-session-events.http.controller';
import { FindSessionEventsQueryHandler } from './queries/find-session-events/find-session-events.query-handler';
import { FindSessionPortsHttpController } from './queries/find-session-ports/find-session-ports.http.controller';
import { FindSessionPortsQueryHandler } from './queries/find-session-ports/find-session-ports.query-handler';
import { FindSessionShareHttpController } from './queries/find-session-share/find-session-share.http.controller';
import { FindSessionShareQueryHandler } from './queries/find-session-share/find-session-share.query-handler';
import { FindSessionSharedPreviewQueryHandler } from './queries/find-session-shared-preview/find-session-shared-preview.query-handler';
import { FindSessionTranscriptHttpController } from './queries/find-session-transcript/find-session-transcript.http.controller';
import { FindSessionTranscriptQueryHandler } from './queries/find-session-transcript/find-session-transcript.query-handler';
import { FindSessionWindowsHttpController } from './queries/find-session-windows/find-session-windows.http.controller';
import { FindSessionWindowsQueryHandler } from './queries/find-session-windows/find-session-windows.query-handler';
import { FindSessionsHttpController } from './queries/find-sessions/find-sessions.http.controller';
import { FindSessionsQueryHandler } from './queries/find-sessions/find-sessions.query-handler';
import { FindSharedSessionHttpController } from './queries/find-shared-session/find-shared-session.http.controller';
import { FindSharedSessionQueryHandler } from './queries/find-shared-session/find-shared-session.query-handler';
import { SearchHostFoldersHttpController } from './queries/search-host-folders/search-host-folders.http.controller';
import { SearchHostFoldersQueryHandler } from './queries/search-host-folders/search-host-folders.query-handler';
import { SearchSessionsQueryHandler } from './queries/search-sessions/search-sessions.query-handler';
import {
  CLOUD_FILES,
  CLOUD_SESSION_REPLY,
  HOST_BROWSER,
  HOST_COMPUTER,
  HOST_EXEC,
  HOST_FOLDERS,
  RECORD_SESSION_EVENTS,
  SESSION_ANALYTICS_READER,
  SESSION_ATTENTION_REPOSITORY,
  SESSION_CHANGES,
  SESSION_CLOUD_CHAT_REPOSITORY,
  SESSION_DISPATCH,
  SESSION_IDLE_CHECKS,
  SESSION_INTERACTION,
  SESSION_LOOKUP,
  SESSION_METER_REPOSITORY,
  SESSION_MUTE_REPOSITORY,
  SESSION_PORTS,
  SESSION_PULL_ACTIVITY_READER,
  SESSION_RECONCILIATION,
  SESSION_SHARE_REPOSITORY,
  SESSION_SHARED_FILES,
  SESSION_SPAWN,
  SESSION_TERMINAL,
  SESSION_TERMINAL_WATCH_REPOSITORY,
  SESSION_TRANSCRIPT,
  SESSION_UNATTENDED_AFTER_MINUTES,
  SESSION_USAGE_READER,
  SESSION_WAKES,
  SESSION_WINDOWS,
  WORK_SESSION_REPOSITORY,
} from './sessions.di-tokens';
import { SessionResource } from './sessions.resource';

/**
 * Registration order matters: every static path is registered before `:id`, or
 * `GET /sessions` would be answered by the detail route with "sessions" as an id.
 * Within the parameterized ones, the longer paths come first for the same reason.
 */
const httpControllers = [
  // `shared-sessions/*`: a guest's two routes, under a path of their own.
  FindSharedSessionHttpController,
  IssueSharedAttachTicketHttpController,
  FindSessionsHttpController,
  CreateSessionHttpController,
  StartCloudSessionHttpController,
  UploadSessionAttachmentHttpController,
  FindSessionEventsHttpController,
  FindSessionTranscriptHttpController,
  IssueAttachTicketHttpController,
  IssueSessionPreviewHttpController,
  SetSessionSharePeopleHttpController,
  FindSessionShareHttpController,
  PutSessionShareHttpController,
  StopSessionShareHttpController,
  PasteSessionImageHttpController,
  AnswerSessionDecisionHttpController,
  SendSessionPromptHttpController,
  StopSessionHttpController,
  RecordCloudStatusHttpController,
  AppendCloudTranscriptHttpController,
  RecordCloudEventsHttpController,
  ClaimCloudRepliesHttpController,
  ReleaseCloudReplyHttpController,
  ConfirmCloudReplyHttpController,
  CollectCloudReplyHttpController,
  SendCloudReplyHttpController,
  FindCloudChatHttpController,
  PrepareSessionHttpController,
  RestartSessionHttpController,
  RetrySessionHttpController,
  AddCheckoutHttpController,
  RemoveCheckoutHttpController,
  FindSessionHttpController,
  RenameSessionHttpController,
  SetSessionMuteHttpController,
  RecordSessionAttentionHttpController,
  SetSessionVisibilityHttpController,
  AcknowledgeSessionReportHttpController,
  MoveSessionHttpController,
  CloseSessionHttpController,
  // `hosts/:id/folders`: the folder picker, here because its recent folders are sessions.
  FindHostFoldersHttpController,
  FindHostPreferencesHttpController,
  UpdateHostPreferencesHttpController,
  SearchHostFoldersHttpController,
  FindSessionPortsHttpController,
  FindSessionWindowsHttpController,
  FindSessionChangesHttpController,
  OpenSessionWindowHttpController,
  CloseSessionWindowHttpController,
  // `cloud-files/:token`: what a cloud session's agent downloads, with no credential.
  FindCloudFileHttpController,
];

const commandHandlers: Provider[] = [
  CreateSessionCommandHandler,
  StartCloudSessionCommandHandler,
  RenameSessionCommandHandler,
  SetSessionMuteCommandHandler,
  RecordSessionAttentionCommandHandler,
  SetSessionVisibilityCommandHandler,
  AcknowledgeSessionReportCommandHandler,
  MoveSessionCommandHandler,
  StopSessionCommandHandler,
  WatchSessionTerminalCommandHandler,
  UnwatchSessionTerminalCommandHandler,
  RecordCloudStatusCommandHandler,
  AppendCloudTranscriptCommandHandler,
  RecordCloudEventsCommandHandler,
  ClaimCloudRepliesCommandHandler,
  ReleaseCloudReplyCommandHandler,
  ConfirmCloudReplyCommandHandler,
  CollectCloudReplyCommandHandler,
  SendCloudReplyCommandHandler,
  PrepareSessionCommandHandler,
  RestartSessionCommandHandler,
  RetrySessionCommandHandler,
  CloseSessionCommandHandler,
  AddCheckoutCommandHandler,
  RemoveCheckoutCommandHandler,
  IssueAttachTicketCommandHandler,
  OpenSessionWindowCommandHandler,
  CloseSessionWindowCommandHandler,
  IssueSessionPreviewCommandHandler,
  PutSessionShareCommandHandler,
  SetSessionSharePeopleCommandHandler,
  StopSessionShareCommandHandler,
  IssueSharedAttachTicketCommandHandler,
  PasteSessionImageCommandHandler,
  AnswerSessionDecisionCommandHandler,
  SendSessionPromptCommandHandler,
  DeliverSessionWakeCommandHandler,
  CheckSessionIdleCommandHandler,
  WakeCloudSessionCommandHandler,
  RunHostCommandCommandHandler,
  SetHostSettingsCommandHandler,
  UseHostComputerCommandHandler,
  UseHostBrowserCommandHandler,
  DriveSessionTerminalCommandHandler,
  UploadSessionAttachmentCommandHandler,
  RecordSessionEventsCommandHandler,
];

const queryHandlers: Provider[] = [
  FindSessionsQueryHandler,
  FindSessionQueryHandler,
  FindSessionEventsQueryHandler,
  FindLatestSessionEventsQueryHandler,
  FindSessionShareQueryHandler,
  FindSharedSessionQueryHandler,
  FindHostFoldersQueryHandler,
  FindHostPreferencesQueryHandler,
  UpdateHostPreferencesCommandHandler,
  SearchHostFoldersQueryHandler,
  FindSessionPortsQueryHandler,
  FindSessionWindowsQueryHandler,
  FindSessionChangesQueryHandler,
  FindSessionSharedPreviewQueryHandler,
  FindSessionTranscriptQueryHandler,
  FindCloudFileQueryHandler,
  FindCloudChatQueryHandler,
  SearchSessionsQueryHandler,
  FindBranchSessionBotsQueryHandler,
];

const adapters: Provider[] = [
  { provide: RECORD_SESSION_EVENTS, useClass: RecordSessionEventsResolver },
  { provide: SESSION_LOOKUP, useClass: SessionLookupResolver },
  { provide: SESSION_INTERACTION, useClass: SessionInteractionResolver },
  { provide: SESSION_RECONCILIATION, useClass: SessionReconciliationResolver },
  { provide: SESSION_SPAWN, useClass: SessionSpawnResolver },
  { provide: SESSION_USAGE_READER, useClass: SessionUsageRepository },
  { provide: SESSION_ANALYTICS_READER, useClass: SessionAnalyticsRepository },
  { provide: SESSION_PULL_ACTIVITY_READER, useClass: SessionPullActivityRepository },
  { provide: CLOUD_FILES, useClass: StorageCloudFilesAdapter },
];

/** What a session's host is asked over its runner link, each on the ports `links/` publishes. */
const relayAdapters: Provider[] = [
  { provide: CLOUD_SESSION_REPLY, useClass: RelayCloudSessionReplyAdapter },
  { provide: SESSION_DISPATCH, useClass: RelayDispatchAdapter },
  { provide: HOST_BROWSER, useClass: RelayHostBrowserAdapter },
  { provide: HOST_COMPUTER, useClass: RelayHostComputerAdapter },
  { provide: HOST_EXEC, useClass: RelayHostExecAdapter },
  { provide: HOST_FOLDERS, useClass: RelayHostFoldersAdapter },
  { provide: SESSION_CHANGES, useClass: RelaySessionChangesAdapter },
  { provide: SESSION_PORTS, useClass: RelaySessionPortsAdapter },
  { provide: SESSION_SHARED_FILES, useClass: RelaySessionSharedFilesAdapter },
  { provide: SESSION_TERMINAL, useClass: RelaySessionTerminalAdapter },
  { provide: SESSION_TRANSCRIPT, useClass: RelaySessionTranscriptAdapter },
  { provide: SESSION_WINDOWS, useClass: RelaySessionWindowsAdapter },
];

/** Sessions: the row, its checkouts, its append-only log and the fold of that log. */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([
      WorkSessionOrmEntity,
      SessionCheckoutOrmEntity,
      WorkSessionEventOrmEntity,
      SessionTurnOrmEntity,
      SessionShareOrmEntity,
      SessionCloudRunOrmEntity,
      SessionCloudLineOrmEntity,
      SessionCloudReplyOrmEntity,
      SessionMuteOrmEntity,
      SessionTokenUsageOrmEntity,
      SessionAttentionOrmEntity,
      SessionToolUsageOrmEntity,
      PlanLimitSampleOrmEntity,
      SessionTerminalWatchOrmEntity,
    ]),
    AuthzKernelModule.forFeature([SessionResource]),
    // The workspace's utility model, which names a session (`UTILITY_LLM`).
    BotsModule,
    // The three modules this one is built on, imported rather than assumed: the
    // project a session belongs to, the machine it may run on, and what a
    // repository is called. The edges that run the other way — "is this project
    // still in use", "what runs on this host" — are contributed from this module's
    // own providers, so neither module has to import this one.
    ProjectsModule,
    HostsModule,
    GithubModule,
    // The runner links this module's relay adapters send on (`LINK_REGISTRY`,
    // `LINK_REPLIES`), and the files staged and parked for a host.
    LinksModule,
    // The workspace's slug for a launch and the workspaces an account owns for
    // its erasure, and nothing else of organizations'.
    OrganizationsModule,
    // `CLOUD_RUNS`: what a cloud session asks its vendor, on its launcher's key.
    CloudAgentsModule,
    // The `session-wakes` queue its worker takes a wake from.
    QueueModule,
  ],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    ...adapters,
    ...relayAdapters,
    WorkSessionMapper,
    WorkSessionResponseMapper,
    SessionResponseFactory,
    SessionShareMapper,
    SessionShareResponseMapper,
    SessionTerminalWatchMapper,
    AttachTicketFactory,
    CloudSessionSyncResolver,
    CloudFollowUpResolver,
    SessionShareAccessResolver,
    SessionPlanFactory,
    SessionLaunchSpecFactory,
    SessionLaunchCredentials,
    RepositoryTokenFactory,
    SessionConversationResolver,
    SessionNamingResolver,
    SessionLoaderResolver,
    SessionAttachmentsResolver,
    CloudAttachmentsResolver,
    CloudTaskFactory,
    // Contributed rather than exported: the implementation is built here, in this
    // module's injector, so it injects this module's repository port while
    // `projects/` reaches across only for the registry.
    ...ProjectsModule.contributeUsage([SessionProjectUsage]),
    // The same shape for hosts: what runs on a machine, for its row in Settings.
    ...HostsModule.contributeUsage([SessionHostUsage]),
    ...UsersModule.contributeAccountErasure([SessionAccountErasure]),
    ...UsersModule.contributeAccountHolds([SessionAccountHold]),
    HostUnpairedStopsSessionsDomainEventHandler,
    SessionTerminalMatchedDomainEventHandler,
    GithubPullWakesDomainEventHandler,
    SessionOwnerGithubResolver,
    SessionWakeRequestedDomainEventHandler,
    SessionIdleCheckScheduledDomainEventHandler,
    SessionCloudActivityDomainEventHandler,
    SessionPromptTyperResolver,
    SessionWakesProcessor,
    SessionIdleChecksProcessor,
    CloudReplyWakesProcessor,
    { provide: SESSION_WAKES, useClass: OutboxSessionWakesAdapter },
    { provide: SESSION_IDLE_CHECKS, useClass: OutboxSessionIdleChecksAdapter },
    {
      provide: SESSION_UNATTENDED_AFTER_MINUTES,
      useFactory: (config: ConfigService) =>
        config.getOrThrow<number>('sessions.unattendedAfterMinutes'),
      inject: [ConfigService],
    },
    HostUnpairedClosesSessionsDomainEventHandler,
    { provide: WORK_SESSION_REPOSITORY, useClass: WorkSessionRepository },
    { provide: SESSION_SHARE_REPOSITORY, useClass: SessionShareRepository },
    { provide: SESSION_MUTE_REPOSITORY, useClass: SessionMuteRepository },
    { provide: SESSION_METER_REPOSITORY, useClass: SessionMeterRepository },
    { provide: SESSION_ATTENTION_REPOSITORY, useClass: SessionAttentionRepository },
    { provide: SESSION_TERMINAL_WATCH_REPOSITORY, useClass: SessionTerminalWatchRepository },
    { provide: SESSION_CLOUD_CHAT_REPOSITORY, useClass: SessionCloudChatRepository },
  ],
  // The three application ports and the usage, analytics and pull activity reads, and nothing
  // else. The repository is this module's persistence adapter: publishing it
  // would let the next slice read and append past `RECORD_SESSION_EVENTS`, which
  // is the door that checks the host. The readers only aggregate, so they can be
  // handed out.
  exports: [
    RECORD_SESSION_EVENTS,
    SESSION_LOOKUP,
    SESSION_INTERACTION,
    SESSION_RECONCILIATION,
    SESSION_SPAWN,
    SESSION_USAGE_READER,
    SESSION_ANALYTICS_READER,
    SESSION_PULL_ACTIVITY_READER,
  ],
})
export class SessionsModule {}
