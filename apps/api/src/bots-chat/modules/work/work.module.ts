import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GithubModule } from '../../../github/github.module';
import { InboundEventsModule } from '../../../inbound-events/inbound-events.module';
import { OrganizationsModule } from '../../../organizations/organizations.module';
import { QueueModule } from '../../../queue/queue.module';
import { BotsChatModule } from '../../bots-chat.module';
import { BotGithubAskDomainEventHandler } from './application/event-handlers/bot-github-ask.domain-event-handler';
import { BotMilestoneDeletedDomainEventHandler } from './application/event-handlers/bot-milestone-deleted.domain-event-handler';
import { BotPullRequestWakeDomainEventHandler } from './application/event-handlers/bot-pull-request-wake.domain-event-handler';
import { BotSessionWakeDomainEventHandler } from './application/event-handlers/bot-session-wake.domain-event-handler';
import { BotTaskWakeDomainEventHandler } from './application/event-handlers/bot-task-wake.domain-event-handler';
import { BotGithubAskResolver } from './application/github/bot-github-ask.resolver';
import { BotGithubToolsFactory } from './application/github/bot-github-tools.factory';
import { BotIssueToolsFactory } from './application/github/bot-issue-tools.factory';
import { BotPullRequestToolsFactory } from './application/github/bot-pull-request-tools.factory';
import { BotPullRequestWatchResolver } from './application/github/bot-pull-request-watch.resolver';
import { BotPullRequestWatchToolsFactory } from './application/github/bot-pull-request-watch-tools.factory';
import { BotRepositoryLookupResolver } from './application/github/bot-repository-lookup.resolver';
import { BotBrowserToolsFactory } from './application/hosts/bot-browser-tools.factory';
import { BotComputerToolsFactory } from './application/hosts/bot-computer-tools.factory';
import { BotHostCommandToolsFactory } from './application/hosts/bot-host-command-tools.factory';
import { BotHostSettingsToolsFactory } from './application/hosts/bot-host-settings-tools.factory';
import { BotHostTargetResolver } from './application/hosts/bot-host-target.resolver';
import { BotHostToolsFactory } from './application/hosts/bot-host-tools.factory';
import { BotNoticeToolsFactory } from './application/notices/bot-notice-tools.factory';
import { BotUrgentNoticeResolver } from './application/notices/bot-urgent-notice.resolver';
import { BotPlanToolsFactory } from './application/projects/bot-plan-tools.factory';
import { BotPlanWatchResolver } from './application/projects/bot-plan-watch.resolver';
import { BotPlanWatchToolsFactory } from './application/projects/bot-plan-watch-tools.factory';
import { BotProjectToolsFactory } from './application/projects/bot-project-tools.factory';
import { BotSessionFileToolsFactory } from './application/sessions/bot-session-file-tools.factory';
import { BotSessionLinkResolver } from './application/sessions/bot-session-link.resolver';
import { BotSessionStartResolver } from './application/sessions/bot-session-start.resolver';
import { BotSessionToolsFactory } from './application/sessions/bot-session-tools.factory';
import { BotSessionWaitResolver } from './application/sessions/bot-session-wait.resolver';
import { BotSessionWakeResolver } from './application/sessions/bot-session-wake.resolver';
import { BotSessionWatchResolver } from './application/sessions/bot-session-watch.resolver';
import { BotTerminalToolsFactory } from './application/sessions/bot-terminal-tools.factory';
import { BotSubscriptionSubjectResolver } from './application/subscriptions/bot-subscription-subject.resolver';
import { BotWatchToolsFactory } from './application/subscriptions/bot-watch-tools.factory';
import { CheckStalledSessionCommandHandler } from './commands/check-stalled-session/check-stalled-session.command-handler';
import { WakeOnAgentNoticeCommandHandler } from './commands/wake-on-agent-notice/wake-on-agent-notice.command-handler';
import { WakeOnGithubAskCommandHandler } from './commands/wake-on-github-ask/wake-on-github-ask.command-handler';
import { WakeOnPullRequestCommandHandler } from './commands/wake-on-pull-request/wake-on-pull-request.command-handler';
import { WakeOnTaskActivityCommandHandler } from './commands/wake-on-task-activity/wake-on-task-activity.command-handler';
import { WakeOnTerminalMatchCommandHandler } from './commands/wake-on-terminal-match/wake-on-terminal-match.command-handler';
import { WakeSubscribedBotCommandHandler } from './commands/wake-subscribed-bot/wake-subscribed-bot.command-handler';
import { BotNoticeMapper } from './database/bot-notice.mapper';
import { BotNoticeOrmEntity } from './database/bot-notice.orm-entity';
import { BotNoticeRepository } from './database/bot-notice.repository';
import { BotSubscriptionMapper } from './database/bot-subscription.mapper';
import { BotSubscriptionOrmEntity } from './database/bot-subscription.orm-entity';
import { BotSubscriptionRepository } from './database/bot-subscription.repository';
import { BotNoticeResponseMapper } from './dtos/bot-notice-response.mapper';
import { BotStallChecksProcessor } from './infrastructure/bot-stall-checks.processor';
import { OutboxBotStallChecksAdapter } from './infrastructure/outbox-bot-stall-checks.adapter';
import { FindWorkspaceBotNoticesHttpController } from './queries/find-workspace-bot-notices/find-workspace-bot-notices.http.controller';
import { FindWorkspaceBotNoticesQueryHandler } from './queries/find-workspace-bot-notices/find-workspace-bot-notices.query-handler';
import { FindWorkspaceBotNoticesPageHttpController } from './queries/find-workspace-bot-notices-page/find-workspace-bot-notices-page.http.controller';
import { FindWorkspaceBotNoticesPageQueryHandler } from './queries/find-workspace-bot-notices-page/find-workspace-bot-notices-page.query-handler';
import {
  BOT_NOTICE_REPOSITORY,
  BOT_STALL_CHECKS,
  BOT_SUBSCRIPTION_REPOSITORY,
} from './work.di-tokens';

/**
 * The work a bot does with the rest of Oppenheimer: sessions it starts, reads and follows,
 * GitHub, projects and their plan, hosts, and the notices it leaves. It offers the tools for
 * them, keeps what a bot follows, and wakes the bot with a turn when there is news. The turns,
 * the chat and the prompt are the parent's.
 */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([BotNoticeOrmEntity, BotSubscriptionOrmEntity]),
    // The `bot-stall-checks` queue the outbox stages each look at a handed-off task on.
    QueueModule,
    // `WORKSPACE_LOOKUP`: only a workspace's owner asks a bot on GitHub.
    OrganizationsModule,
    // An ask on GitHub reads what was written from the stored event (`INBOUND_EVENT_LOOKUP`).
    InboundEventsModule,
    // A repository past the listing is asked for by its id (`REPOSITORY_ACCESS`).
    GithubModule,
    // The parent, which offers these tools to a turn and runs the turns a wake queues. It never
    // imports this module.
    BotsChatModule,
  ],
  controllers: [FindWorkspaceBotNoticesHttpController, FindWorkspaceBotNoticesPageHttpController],
  providers: [
    WakeSubscribedBotCommandHandler,
    CheckStalledSessionCommandHandler,
    WakeOnAgentNoticeCommandHandler,
    WakeOnTerminalMatchCommandHandler,
    WakeOnGithubAskCommandHandler,
    WakeOnPullRequestCommandHandler,
    WakeOnTaskActivityCommandHandler,
    FindWorkspaceBotNoticesQueryHandler,
    FindWorkspaceBotNoticesPageQueryHandler,
    ...BotsChatModule.contributeTools({
      notices: BotNoticeToolsFactory,
      hosts: BotHostToolsFactory,
      sessions: BotSessionToolsFactory,
      hostCommands: BotHostCommandToolsFactory,
      hostSettings: BotHostSettingsToolsFactory,
      terminals: BotTerminalToolsFactory,
      computers: BotComputerToolsFactory,
      browsers: BotBrowserToolsFactory,
      sessionFiles: BotSessionFileToolsFactory,
      watches: BotWatchToolsFactory,
      plan: BotPlanToolsFactory,
      planWatches: BotPlanWatchToolsFactory,
      projects: BotProjectToolsFactory,
      github: BotGithubToolsFactory,
      pullRequests: BotPullRequestToolsFactory,
      pullRequestWatches: BotPullRequestWatchToolsFactory,
      issues: BotIssueToolsFactory,
    }),
    BotNoticeMapper,
    BotNoticeResponseMapper,
    BotSubscriptionMapper,
    BotGithubAskResolver,
    BotHostTargetResolver,
    BotSessionStartResolver,
    BotSessionWatchResolver,
    BotPullRequestWatchResolver,
    BotRepositoryLookupResolver,
    BotPlanWatchResolver,
    BotSessionWakeResolver,
    BotSessionLinkResolver,
    BotSessionWaitResolver,
    BotSubscriptionSubjectResolver,
    BotUrgentNoticeResolver,
    BotSessionWakeDomainEventHandler,
    BotPullRequestWakeDomainEventHandler,
    BotGithubAskDomainEventHandler,
    BotTaskWakeDomainEventHandler,
    BotMilestoneDeletedDomainEventHandler,
    BotStallChecksProcessor,
    { provide: BOT_NOTICE_REPOSITORY, useClass: BotNoticeRepository },
    { provide: BOT_SUBSCRIPTION_REPOSITORY, useClass: BotSubscriptionRepository },
    { provide: BOT_STALL_CHECKS, useClass: OutboxBotStallChecksAdapter },
  ],
})
export class BotWorkModule {}
