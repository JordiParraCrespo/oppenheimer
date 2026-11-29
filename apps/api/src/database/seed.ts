import '@oppenheimer/env/load';
import { OutboxMessageSchema, OutboxService } from '@oppenheimer/backend-ddd';
import { ROLES, type Role } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { ApiTokenOrmEntity } from '../api-tokens/database/api-token.orm-entity';
import { Account } from '../auth/database/account.orm-entity';
import { CredentialCutoffOrmEntity } from '../auth/database/credential-cutoff.orm-entity';
import { OAuthAccessTokenOrmEntity } from '../auth/database/oauth-access-token.orm-entity';
import { OAuthApplicationOrmEntity } from '../auth/database/oauth-application.orm-entity';
import { OAuthConsentOrmEntity } from '../auth/database/oauth-consent.orm-entity';
import { Session } from '../auth/database/session.orm-entity';
import { Verification } from '../auth/database/verification.orm-entity';
import { auth, closeAuthConnections } from '../auth/infrastructure/better-auth.config';
import { BetterAuthSessionCacheAdapter } from '../auth/infrastructure/better-auth-session-cache.adapter';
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
import { BotApprovalOrmEntity } from '../bots-chat/database/bot-approval.orm-entity';
import { BotAttachmentOrmEntity } from '../bots-chat/database/bot-attachment.orm-entity';
import { BotConversationOrmEntity } from '../bots-chat/database/bot-conversation.orm-entity';
import { BotConversationSummaryOrmEntity } from '../bots-chat/database/bot-conversation-summary.orm-entity';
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
import { ProvisionPersonalWorkspaceCommand } from '../organizations/commands/provision-personal-workspace/provision-personal-workspace.command';
import { ProvisionPersonalWorkspaceCommandHandler } from '../organizations/commands/provision-personal-workspace/provision-personal-workspace.command-handler';
import { InvitationOrmEntity } from '../organizations/database/invitation.orm-entity';
import { MemberOrmEntity } from '../organizations/database/member.orm-entity';
import { OrganizationOrmEntity } from '../organizations/database/organization.orm-entity';
import { PersonalWorkspaceRepository } from '../organizations/database/personal-workspace.repository';
import { TeamOrmEntity } from '../organizations/database/team.orm-entity';
import { TeamMemberOrmEntity } from '../organizations/database/team-member.orm-entity';
import { UserSettingsOrmEntity } from '../profile/database/user-settings.orm-entity';
import { ProjectOrmEntity } from '../projects/database/project.orm-entity';
import { ProjectRepositoryOrmEntity } from '../projects/database/project-repository.orm-entity';
import { CiFindingOrmEntity } from '../pull-requests/database/ci-finding.orm-entity';
import { ReviewSessionOrmEntity } from '../pull-requests/database/review-session.orm-entity';
import { WatchedRepositoryOrmEntity } from '../pull-requests/database/watched-repository.orm-entity';
import { AssignDefaultRoleCommand } from '../roles/commands/assign-default-role/assign-default-role.command';
import { AssignDefaultRoleCommandHandler } from '../roles/commands/assign-default-role/assign-default-role.command-handler';
import { RoleOrmEntity } from '../roles/database/role.orm-entity';
import { RoleRepository } from '../roles/database/role.repository';
import { RoleCatalogVersionOrmEntity } from '../roles/database/role-catalog-version.orm-entity';
import { UserRoleOrmEntity } from '../roles/database/user-role.orm-entity';
import { UserRoleRepository } from '../roles/database/user-role.repository';
import { UserRoleVersionOrmEntity } from '../roles/database/user-role-version.orm-entity';
import { RoleMapper } from '../roles/roles.mapper';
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

const dataSource = new DataSource({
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
    HostOrmEntity,
    HostPairingTokenOrmEntity,
    HostInventoryOrmEntity,
    HostPresenceOrmEntity,
    HostNetworkOrmEntity,
    HostEventOrmEntity,
    UserRoleOrmEntity,
    RoleCatalogVersionOrmEntity,
    UserRoleVersionOrmEntity,
    GithubInstallationOrmEntity,
    OrganizationOrmEntity,
    MemberOrmEntity,
    TeamOrmEntity,
    TeamMemberOrmEntity,
    InvitationOrmEntity,
    ProjectOrmEntity,
    ProjectRepositoryOrmEntity,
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
    BotLoopOrmEntity,
    BotNoticeOrmEntity,
    BotModelCallOrmEntity,
    InboxMarkOrmEntity,
    InboxReportOrmEntity,
    BotApprovalOrmEntity,
    BotQuestionOrmEntity,
    BotFormOrmEntity,
    BotToolPermissionOrmEntity,
    BotPermissionRuleOrmEntity,
    BotConversationSummaryOrmEntity,
    BotMemoryDreamOrmEntity,
    ReviewSessionOrmEntity,
    CiFindingOrmEntity,
    FeatureFlagOrmEntity,
    FlagSegmentOrmEntity,
    FlagChangeOrmEntity,
    OutboxMessageSchema,
  ],
});

interface SeedUser {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role: Role;
}

/**
 * Seed passwords are development conveniences. They can be overridden per role
 * from the environment so a non-throwaway database is never seeded with the
 * published defaults; production seeding is refused outright (see `seed()`).
 */
const seedPassword = (envVar: string, fallback: string): string =>
  process.env[envVar]?.trim() || fallback;

const seedUsers: SeedUser[] = [
  {
    email: 'superadmin@oppenheimer.dev',
    password: seedPassword('SEED_SUPERADMIN_PASSWORD', 'superadmin123456'),
    firstName: 'Super',
    lastName: 'Admin',
    role: 'superadmin',
  },
  {
    email: 'admin@oppenheimer.dev',
    password: seedPassword('SEED_ADMIN_PASSWORD', 'admin123456'),
    firstName: 'Admin',
    lastName: 'User',
    role: 'admin',
  },
  {
    email: 'user@oppenheimer.dev',
    password: seedPassword('SEED_USER_PASSWORD', 'user123456'),
    firstName: 'Test',
    lastName: 'User',
    role: 'user',
  },
];

// The published defaults. In production they are treated as "no password set".
const DEFAULT_SEED_PASSWORDS = new Set(['superadmin123456', 'admin123456', 'user123456']);
const MIN_PRODUCTION_SEED_PASSWORD_LENGTH = 12;

async function seed() {
  // The published default passwords would be an instant account takeover.
  if (process.env.NODE_ENV === 'production') {
    if (process.env.ALLOW_PRODUCTION_SEED !== 'true') {
      throw new Error(
        'Refusing to seed with NODE_ENV=production. This seed creates well-known ' +
          'admin accounts and is intended for development only. If you really mean ' +
          'to, set strong SEED_SUPERADMIN_PASSWORD / SEED_ADMIN_PASSWORD / ' +
          'SEED_USER_PASSWORD and ALLOW_PRODUCTION_SEED=true.',
      );
    }
    // The override does not bypass the point of the refusal: every account must
    // carry a real, non-default password, or a known-password superadmin lands
    // in production exactly as if the guard were off.
    for (const seedUser of seedUsers) {
      if (
        DEFAULT_SEED_PASSWORDS.has(seedUser.password) ||
        seedUser.password.length < MIN_PRODUCTION_SEED_PASSWORD_LENGTH
      ) {
        throw new Error(
          `Refusing to seed ${seedUser.email} in production with a missing, default, or weak ` +
            `password. Set a strong SEED_${seedUser.role.toUpperCase()}_PASSWORD ` +
            `(at least ${MIN_PRODUCTION_SEED_PASSWORD_LENGTH} characters) before enabling ` +
            'ALLOW_PRODUCTION_SEED.',
        );
      }
    }
  }

  await dataSource.initialize();
  const userRepo = dataSource.getRepository(UserOrmEntity);
  const roleRepo = dataSource.getRepository(RoleOrmEntity);
  const userRoleRepo = dataSource.getRepository(UserRoleOrmEntity);

  // The use cases sign-up owes a new account, hand-wired: the seed is a standalone
  // script with its own DataSource, and booting the application for three rows would
  // drag in Redis, the queues and the outbox relay. Constructing the handlers keeps one
  // implementation of "the default role" and "a personal workspace". The sign-up hook
  // finds no command bus outside the API and does nothing, so the script calls the
  // handlers itself.
  const roleMapper = new RoleMapper();
  const roleRepository = new RoleRepository(roleRepo, roleMapper, new OutboxService(dataSource));
  const userRoleRepository = new UserRoleRepository(userRoleRepo, roleRepo, roleMapper);
  const assignDefaultRole = new AssignDefaultRoleCommandHandler(roleRepository, userRoleRepository);
  const provisionPersonalWorkspace = new ProvisionPersonalWorkspaceCommandHandler(
    new PersonalWorkspaceRepository(dataSource, new OutboxService(dataSource), userRoleRepository),
    roleRepository,
    new BetterAuthSessionCacheAdapter(),
  );

  for (const seedUser of seedUsers) {
    const existing = await userRepo.findOneBy({ email: seedUser.email });
    if (existing) continue;

    // Create the user (and its credential account) through Better Auth so the
    // password is hashed with the same algorithm used at login.
    await auth.api.signUpEmail({
      body: {
        email: seedUser.email,
        password: seedUser.password,
        name: `${seedUser.firstName} ${seedUser.lastName}`,
        firstName: seedUser.firstName,
        lastName: seedUser.lastName,
      },
    });

    // Neither `role` nor `emailVerified` is settable on sign-up.
    await userRepo.update({ email: seedUser.email }, { role: seedUser.role, emailVerified: true });

    // Only the elevation is written here: the default `user` grant every
    // account gets belongs to `AssignDefaultRoleCommandHandler`, which the loop
    // below runs for all of them.
    const user = await userRepo.findOneBy({ email: seedUser.email });
    const role = await roleRepo.findOneBy({ name: seedUser.role });
    if (user && role && seedUser.role !== ROLES.USER) {
      await userRoleRepository.assignRoleToUser(user.id, role.id, null);
    }

    console.log(`Created ${seedUser.role} user: ${seedUser.email}`);
  }

  // For every seed account, not only the ones just created, so a database
  // seeded before the default role or personal workspace existed is repaired.
  // Both handlers are idempotent.
  for (const seedUser of seedUsers) {
    const user = await userRepo.findOneBy({ email: seedUser.email });
    if (!user) continue;
    await assignDefaultRole.execute(new AssignDefaultRoleCommand({ userId: user.id }));
    const created = await provisionPersonalWorkspace.execute(
      new ProvisionPersonalWorkspaceCommand({
        userId: user.id,
        email: user.email,
        name: user.name,
      }),
    );
    if (created) console.log(`Created personal workspace for ${seedUser.email}`);
  }

  console.log('Seeding complete.');
  await dataSource.destroy();
  // Close what importing `auth` opened, or this script hangs here with its work
  // already done.
  await closeAuthConnections();
}

seed().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});
