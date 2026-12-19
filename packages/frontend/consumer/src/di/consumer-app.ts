import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import type { AnalyticsRepository } from '../modules/analytics';
import { AnalyticsModule } from '../modules/analytics';
import type { ArtifactsRepository } from '../modules/artifacts';
import { ArtifactsModule } from '../modules/artifacts';
import type { AutomationsRepository } from '../modules/automations';
import { AutomationsModule } from '../modules/automations';
import type { BotsRepository } from '../modules/bots';
import { BotsModule } from '../modules/bots';
import type { CalendarRepository } from '../modules/calendar';
import { CalendarModule } from '../modules/calendar';
import type { CloudAgentsRepository } from '../modules/cloud-agents';
import { CloudAgentsModule } from '../modules/cloud-agents';
import type { HostsRepository, HostsService } from '../modules/hosts';
import { HostsModule } from '../modules/hosts';
import type { InboxRepository } from '../modules/inbox';
import { InboxModule } from '../modules/inbox';
import type { InstallationsRepository } from '../modules/installations';
import { InstallationsModule } from '../modules/installations';
import type { MailRepository } from '../modules/mail';
import { MailModule } from '../modules/mail';
import type { OrganizationsService } from '../modules/organizations';
import { OrganizationsModule } from '../modules/organizations';
import type { PermissionsRepository } from '../modules/permissions';
import { PermissionsModule } from '../modules/permissions';
import type { ProfileService } from '../modules/profile';
import { ProfileModule } from '../modules/profile';
import type { ProjectsRepository } from '../modules/projects';
import { ProjectsModule } from '../modules/projects';
import type { PullRequestsRepository } from '../modules/pull-requests';
import { PullRequestsModule } from '../modules/pull-requests';
import type { SessionsService } from '../modules/sessions';
import { SessionsModule } from '../modules/sessions';
import type { SlackRepository } from '../modules/slack';
import { SlackModule } from '../modules/slack';
import type { SubscriptionsRepository } from '../modules/subscriptions';
import { SubscriptionsModule } from '../modules/subscriptions';
import type { TasksRepository } from '../modules/tasks';
import { TasksModule } from '../modules/tasks';
import type { TelegramRepository } from '../modules/telegram';
import { TelegramModule } from '../modules/telegram';
import type { VoiceRepository } from '../modules/voice';
import { VoiceModule } from '../modules/voice';
import type { WhatsappRepository } from '../modules/whatsapp';
import { WhatsappModule } from '../modules/whatsapp';
import { TOKENS } from './tokens';

/**
 * What a consumer app loads into `OppenheimerApp.create({ modules })`. Loading these
 * is what makes an app the consumer product.
 */
export const consumerModules = [
  SessionsModule,
  ProjectsModule,
  AutomationsModule,
  BotsModule,
  PullRequestsModule,
  TasksModule,
  CalendarModule,
  AnalyticsModule,
  CloudAgentsModule,
  SubscriptionsModule,
  MailModule,
  WhatsappModule,
  TelegramModule,
  SlackModule,
  HostsModule,
  InboxModule,
  ArtifactsModule,
  InstallationsModule,
  PermissionsModule,
  OrganizationsModule,
  ProfileModule,
  VoiceModule,
];

/**
 * The consumer product's modules, resolved from the kernel container: a
 * module's service where it has a use case to hold (sessions, profile,
 * organizations), its repository where it has none.
 *
 * `OppenheimerApp` only knows the kernel; the product's services are reached
 * through the container, and this wrapper is the one place that does so, so
 * the query hooks read `app.sessions` like they read `app.auth`.
 */
export class ConsumerApp {
  private static readonly instances = new WeakMap<OppenheimerApp, ConsumerApp>();

  private constructor(public readonly kernel: OppenheimerApp) {}

  static for(app: OppenheimerApp): ConsumerApp {
    let instance = ConsumerApp.instances.get(app);
    if (!instance) {
      instance = new ConsumerApp(app);
      ConsumerApp.instances.set(app, instance);
    }
    return instance;
  }

  get auth() {
    return this.kernel.auth;
  }

  get users() {
    return this.kernel.users;
  }

  /** The product: sessions on hosts the user owns. */
  get sessions(): SessionsService {
    return this.kernel.container.get(TOKENS.SessionsService);
  }

  /** The caller's Inbox marks: an item done, snoozed, lowered or deleted. */
  get inbox(): InboxRepository {
    return this.kernel.container.get(TOKENS.InboxRepository);
  }

  /** The bodies of work sessions belong to, and what New session is prefilled with. */
  get projects(): ProjectsRepository {
    return this.kernel.container.get(TOKENS.ProjectsRepository);
  }

  /** Saved prompts that start sessions on a schedule or an event, and the runs they made. */
  get automations(): AutomationsRepository {
    return this.kernel.container.get(TOKENS.AutomationsRepository);
  }

  /** The Employees section: bots, their sidebar groups, their soul and instructions, their memory. */
  get bots(): BotsRepository {
    return this.kernel.container.get(TOKENS.BotsRepository);
  }

  /** Pull requests on GitHub: the queue, a briefing, reviews and merges in the user's name, analytics. */
  get pullRequests(): PullRequestsRepository {
    return this.kernel.container.get(TOKENS.PullRequestsRepository);
  }

  /** Plan's board: tasks, the milestones over them, and the sessions a task started or links. */
  get tasks(): TasksRepository {
    return this.kernel.container.get(TOKENS.TasksRepository);
  }

  /** Analytics: the reader's time on sessions, and the agents' tokens, cost, plan share, models and tools. */
  get analytics(): AnalyticsRepository {
    return this.kernel.container.get(TOKENS.AnalyticsRepository);
  }

  /** Plan's calendar: the workspace's events and the viewer's Google Calendar. */
  get calendar(): CalendarRepository {
    return this.kernel.container.get(TOKENS.CalendarRepository);
  }

  /** The pages the workspace's bots published to Artifacts. */
  get artifacts(): ArtifactsRepository {
    return this.kernel.container.get(TOKENS.ArtifactsRepository);
  }

  /** Coding agents in a vendor's cloud, on the reader's own key for the vendor. */
  get cloudAgents(): CloudAgentsRepository {
    return this.kernel.container.get(TOKENS.CloudAgentsRepository);
  }

  /** The paid plans the workspace keeps, for Analytics' spend and renewals. */
  get subscriptions(): SubscriptionsRepository {
    return this.kernel.container.get(TOKENS.SubscriptionsRepository);
  }

  get mail(): MailRepository {
    return this.kernel.container.get(TOKENS.MailRepository);
  }

  /** The reader's WhatsApp numbers, linked as devices on their hosts for their bots. */
  get whatsapp(): WhatsappRepository {
    return this.kernel.container.get(TOKENS.WhatsappRepository);
  }

  /** The reader's bots' own Slack apps, through which they ask their bots in Slack. */
  get slack(): SlackRepository {
    return this.kernel.container.get(TOKENS.SlackRepository);
  }

  /** The reader's Telegram bots, made with @BotFather and polled by their hosts for their bots. */
  get telegram(): TelegramRepository {
    return this.kernel.container.get(TOKENS.TelegramRepository);
  }

  /** Dictation: a recording in, the text it says out. */
  get voice(): VoiceRepository {
    return this.kernel.container.get(TOKENS.VoiceRepository);
  }

  get hosts(): HostsRepository {
    return this.kernel.container.get(TOKENS.HostsRepository);
  }

  /** What a host offers beyond its rows: its own desktop, live. */
  get hostDesktops(): HostsService {
    return this.kernel.container.get(TOKENS.HostsService);
  }

  /** The GitHub App installations this workspace has connected. */
  get installations(): InstallationsRepository {
    return this.kernel.container.get(TOKENS.InstallationsRepository);
  }

  /** The permission catalog OAuth consent names scopes from. */
  get permissions(): PermissionsRepository {
    return this.kernel.container.get(TOKENS.PermissionsRepository);
  }

  get organizations(): OrganizationsService {
    return this.kernel.container.get(TOKENS.OrganizationsService);
  }

  get profile(): ProfileService {
    return this.kernel.container.get(TOKENS.ProfileService);
  }
}
