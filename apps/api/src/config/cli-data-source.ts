import { OutboxMessageSchema } from '@oppenheimer/backend-ddd';
import type { DataSourceOptions } from 'typeorm';
import { ApiTokenOrmEntity } from '../api-tokens/database/api-token.orm-entity';
import { ArtifactOrmEntity } from '../artifacts/database/artifact.orm-entity';
import { Account } from '../auth/database/account.orm-entity';
import { CredentialCutoffOrmEntity } from '../auth/database/credential-cutoff.orm-entity';
import { OAuthAccessTokenOrmEntity } from '../auth/database/oauth-access-token.orm-entity';
import { OAuthApplicationOrmEntity } from '../auth/database/oauth-application.orm-entity';
import { OAuthConsentOrmEntity } from '../auth/database/oauth-consent.orm-entity';
import { Session } from '../auth/database/session.orm-entity';
import { Verification } from '../auth/database/verification.orm-entity';
import { AccessGrantOrmEntity } from '../authz/database/access-grant.orm-entity';
import { AutomationOrmEntity } from '../automations/database/automation.orm-entity';
import { AutomationRevisionOrmEntity } from '../automations/database/automation-revision.orm-entity';
import { AutomationRunOrmEntity } from '../automations/database/automation-run.orm-entity';
import { AutomationSettingsOrmEntity } from '../automations/database/automation-settings.orm-entity';
import { AutomationTriggerOrmEntity } from '../automations/database/automation-trigger.orm-entity';
import { AutomationTriggerSubjectOrmEntity } from '../automations/database/automation-trigger-subject.orm-entity';
import { AutomationWebhookOrmEntity } from '../automations/database/automation-webhook.orm-entity';
import { BotOrmEntity } from '../bots/database/bot.orm-entity';
import { BotDocumentOrmEntity } from '../bots/database/bot-document.orm-entity';
import { BotDocumentRevisionOrmEntity } from '../bots/database/bot-document-revision.orm-entity';
import { BotGroupOrmEntity } from '../bots/database/bot-group.orm-entity';
import { BotMemoryFactOrmEntity } from '../bots/database/bot-memory-fact.orm-entity';
import { BotSkillOrmEntity } from '../bots/database/bot-skill.orm-entity';
import { ModelProviderCredentialOrmEntity } from '../bots/database/model-provider-credential.orm-entity';
import { PersonMemoryOrmEntity } from '../bots/database/person-memory.orm-entity';
import { UtilityModelSettingsOrmEntity } from '../bots/database/utility-model-settings.orm-entity';
import { BotApprovalOrmEntity } from '../bots-chat/database/bot-approval.orm-entity';
import { BotAttachmentOrmEntity } from '../bots-chat/database/bot-attachment.orm-entity';
import { BotConversationOrmEntity } from '../bots-chat/database/bot-conversation.orm-entity';
import { BotConversationSummaryOrmEntity } from '../bots-chat/database/bot-conversation-summary.orm-entity';
import { BotFollowUpOrmEntity } from '../bots-chat/database/bot-follow-up.orm-entity';
import { BotFormOrmEntity } from '../bots-chat/database/bot-form.orm-entity';
import { BotGoalOrmEntity } from '../bots-chat/database/bot-goal.orm-entity';
import { BotLoopOrmEntity } from '../bots-chat/database/bot-loop.orm-entity';
import { BotMemoryDreamOrmEntity } from '../bots-chat/database/bot-memory-dream.orm-entity';
import { BotMessageOrmEntity } from '../bots-chat/database/bot-message.orm-entity';
import { BotModelCallOrmEntity } from '../bots-chat/database/bot-model-call.orm-entity';
import { BotNoticeOrmEntity } from '../bots-chat/database/bot-notice.orm-entity';
import { BotPermissionRuleOrmEntity } from '../bots-chat/database/bot-permission-rule.orm-entity';
import { BotQuestionOrmEntity } from '../bots-chat/database/bot-question.orm-entity';
import { BotSubscriptionOrmEntity } from '../bots-chat/database/bot-subscription.orm-entity';
import { BotToolPermissionOrmEntity } from '../bots-chat/database/bot-tool-permission.orm-entity';
import { BotTurnOrmEntity } from '../bots-chat/database/bot-turn.orm-entity';
import { PlacesUsageOrmEntity } from '../bots-chat/database/places-usage.orm-entity';
import { CalendarConnectionOrmEntity } from '../calendar/database/calendar-connection.orm-entity';
import { CalendarEventOrmEntity } from '../calendar/database/calendar-event.orm-entity';
import { CloudAgentCredentialOrmEntity } from '../cloud-agents/database/cloud-agent-credential.orm-entity';
import { FeatureFlagOrmEntity } from '../feature-flags/database/feature-flag.orm-entity';
import { FlagChangeOrmEntity } from '../feature-flags/database/flag-change.orm-entity';
import { FlagSegmentOrmEntity } from '../feature-flags/database/flag-segment.orm-entity';
import { GithubInstallationOrmEntity } from '../github/database/github-installation.orm-entity';
import { GithubTokenOrmEntity } from '../github/database/github-token.orm-entity';
import { GithubTokenPinOrmEntity } from '../github/database/github-token-pin.orm-entity';
import { GithubUserGrantOrmEntity } from '../github/database/github-user-grant.orm-entity';
import { HostOrmEntity } from '../hosts/database/host.orm-entity';
import { HostEventOrmEntity } from '../hosts/database/host-event.orm-entity';
import { HostInventoryOrmEntity } from '../hosts/database/host-inventory.orm-entity';
import { HostNetworkOrmEntity } from '../hosts/database/host-network.orm-entity';
import { HostPairingTokenOrmEntity } from '../hosts/database/host-pairing-token.orm-entity';
import { HostPresenceOrmEntity } from '../hosts/database/host-presence.orm-entity';
import { InboundDeliveryOrmEntity } from '../inbound-events/database/inbound-delivery.orm-entity';
import { InboundEventOrmEntity } from '../inbound-events/database/inbound-event.orm-entity';
import { InboxMarkOrmEntity } from '../inbox/database/inbox-mark.orm-entity';
import { InboxReportOrmEntity } from '../inbox/database/inbox-report.orm-entity';
import { GmailConnectionOrmEntity } from '../mail/database/gmail-connection.orm-entity';
import { GmailWatchCheckOrmEntity } from '../mail/database/gmail-watch-check.orm-entity';
import { MailSendOrmEntity } from '../mail/database/mail-send.orm-entity';
import { MailWatchStateOrmEntity } from '../mail/database/mail-watch-state.orm-entity';
import { InvitationOrmEntity } from '../organizations/database/invitation.orm-entity';
import { MemberOrmEntity } from '../organizations/database/member.orm-entity';
import { OrganizationOrmEntity } from '../organizations/database/organization.orm-entity';
import { TeamOrmEntity } from '../organizations/database/team.orm-entity';
import { TeamMemberOrmEntity } from '../organizations/database/team-member.orm-entity';
import { UserSettingsOrmEntity } from '../profile/database/user-settings.orm-entity';
import { ProjectOrmEntity } from '../projects/database/project.orm-entity';
import { ProjectRepositoryOrmEntity } from '../projects/database/project-repository.orm-entity';
import { CiFindingOrmEntity } from '../pull-requests/database/ci-finding.orm-entity';
import { ReviewSessionOrmEntity } from '../pull-requests/database/review-session.orm-entity';
import { WatchedRepositoryOrmEntity } from '../pull-requests/database/watched-repository.orm-entity';
import { RoleOrmEntity } from '../roles/database/role.orm-entity';
import { RoleCatalogVersionOrmEntity } from '../roles/database/role-catalog-version.orm-entity';
import { UserRoleOrmEntity } from '../roles/database/user-role.orm-entity';
import { UserRoleVersionOrmEntity } from '../roles/database/user-role-version.orm-entity';
import { SessionCheckoutOrmEntity } from '../sessions/database/session-checkout.orm-entity';
import { SessionCloudLineOrmEntity } from '../sessions/database/session-cloud-line.orm-entity';
import { SessionCloudReplyOrmEntity } from '../sessions/database/session-cloud-reply.orm-entity';
import { SessionCloudRunOrmEntity } from '../sessions/database/session-cloud-run.orm-entity';
import { SessionShareOrmEntity } from '../sessions/database/session-share.orm-entity';
import { SessionTerminalWatchOrmEntity } from '../sessions/database/session-terminal-watch.orm-entity';
import { SessionTurnOrmEntity } from '../sessions/database/session-turn.orm-entity';
import { WorkSessionOrmEntity } from '../sessions/database/work-session.orm-entity';
import { WorkSessionEventOrmEntity } from '../sessions/database/work-session-event.orm-entity';
import { SlackAccountOrmEntity } from '../slack/database/slack-account.orm-entity';
import { MilestoneOrmEntity } from '../tasks/database/milestone.orm-entity';
import { PlanEventOrmEntity } from '../tasks/database/plan-event.orm-entity';
import { TaskOrmEntity } from '../tasks/database/task.orm-entity';
import { TaskSessionOrmEntity } from '../tasks/database/task-session.orm-entity';
import { TelegramAccountOrmEntity } from '../telegram/database/telegram-account.orm-entity';
import { TelegramMessageOrmEntity } from '../telegram/database/telegram-message.orm-entity';
import { UserOrmEntity } from '../users/database/user.orm-entity';
import { VoiceSettingsOrmEntity } from '../voice/database/voice-settings.orm-entity';
import { WhatsappAccountOrmEntity } from '../whatsapp/database/whatsapp-account.orm-entity';
import { WhatsappChatGrantOrmEntity } from '../whatsapp/database/whatsapp-chat-grant.orm-entity';
import { WhatsappKnownChatOrmEntity } from '../whatsapp/database/whatsapp-known-chat.orm-entity';
import { WhatsappMessageOrmEntity } from '../whatsapp/database/whatsapp-message.orm-entity';

/**
 * The connection and entities of the DataSources that run outside Nest: the
 * TypeORM CLI (`data-source.ts`) and the seed (`database/seed.ts`). The app
 * itself loads entities through `autoLoadEntities` in `AppModule`, so a new ORM
 * entity is registered here once, beside its module's `TypeOrmModule.forFeature`.
 */
export const cliDataSourceOptions = {
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: Number.parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USERNAME || 'oppenheimer',
  password: process.env.DB_PASSWORD || 'oppenheimer',
  database: process.env.DB_DATABASE || 'oppenheimer',
  entities: [
    UserOrmEntity,
    UserSettingsOrmEntity,
    Session,
    Account,
    Verification,
    ApiTokenOrmEntity,
    OAuthApplicationOrmEntity,
    OAuthAccessTokenOrmEntity,
    OAuthConsentOrmEntity,
    CredentialCutoffOrmEntity,
    RoleOrmEntity,
    AccessGrantOrmEntity,
    GithubInstallationOrmEntity,
    ProjectOrmEntity,
    ProjectRepositoryOrmEntity,
    HostOrmEntity,
    HostPairingTokenOrmEntity,
    HostInventoryOrmEntity,
    HostPresenceOrmEntity,
    HostNetworkOrmEntity,
    HostEventOrmEntity,
    WorkSessionOrmEntity,
    SessionCheckoutOrmEntity,
    WorkSessionEventOrmEntity,
    SessionTurnOrmEntity,
    SessionShareOrmEntity,
    SessionCloudLineOrmEntity,
    SessionCloudReplyOrmEntity,
    SessionTerminalWatchOrmEntity,
    InboundDeliveryOrmEntity,
    InboundEventOrmEntity,
    AutomationOrmEntity,
    AutomationRevisionOrmEntity,
    AutomationTriggerOrmEntity,
    AutomationTriggerSubjectOrmEntity,
    AutomationRunOrmEntity,
    AutomationSettingsOrmEntity,
    AutomationWebhookOrmEntity,
    VoiceSettingsOrmEntity,
    UtilityModelSettingsOrmEntity,
    TaskOrmEntity,
    MilestoneOrmEntity,
    PlanEventOrmEntity,
    TaskSessionOrmEntity,
    CalendarEventOrmEntity,
    CalendarConnectionOrmEntity,
    GmailConnectionOrmEntity,
    GmailWatchCheckOrmEntity,
    MailSendOrmEntity,
    MailWatchStateOrmEntity,
    WhatsappAccountOrmEntity,
    WhatsappMessageOrmEntity,
    WhatsappChatGrantOrmEntity,
    WhatsappKnownChatOrmEntity,
    TelegramAccountOrmEntity,
    SlackAccountOrmEntity,
    TelegramMessageOrmEntity,
    SessionCloudRunOrmEntity,
    CloudAgentCredentialOrmEntity,
    GithubUserGrantOrmEntity,
    GithubTokenOrmEntity,
    GithubTokenPinOrmEntity,
    WatchedRepositoryOrmEntity,
    BotOrmEntity,
    BotGroupOrmEntity,
    BotDocumentOrmEntity,
    BotDocumentRevisionOrmEntity,
    BotMemoryFactOrmEntity,
    PersonMemoryOrmEntity,
    BotSkillOrmEntity,
    ModelProviderCredentialOrmEntity,
    BotTurnOrmEntity,
    BotMessageOrmEntity,
    BotConversationOrmEntity,
    BotAttachmentOrmEntity,
    BotSubscriptionOrmEntity,
    BotGoalOrmEntity,
    BotFollowUpOrmEntity,
    BotLoopOrmEntity,
    BotNoticeOrmEntity,
    BotModelCallOrmEntity,
    PlacesUsageOrmEntity,
    InboxMarkOrmEntity,
    InboxReportOrmEntity,
    ArtifactOrmEntity,
    BotApprovalOrmEntity,
    BotQuestionOrmEntity,
    BotFormOrmEntity,
    BotToolPermissionOrmEntity,
    BotPermissionRuleOrmEntity,
    BotConversationSummaryOrmEntity,
    BotMemoryDreamOrmEntity,
    ReviewSessionOrmEntity,
    CiFindingOrmEntity,
    UserRoleOrmEntity,
    RoleCatalogVersionOrmEntity,
    UserRoleVersionOrmEntity,
    OrganizationOrmEntity,
    MemberOrmEntity,
    InvitationOrmEntity,
    TeamOrmEntity,
    TeamMemberOrmEntity,
    FeatureFlagOrmEntity,
    FlagSegmentOrmEntity,
    FlagChangeOrmEntity,
    OutboxMessageSchema,
  ],
} satisfies DataSourceOptions;
