import { Module, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { GithubModule } from '../github/github.module';
import { ProjectsModule } from '../projects/projects.module';
import { QueueModule } from '../queue/queue.module';
import { SessionsModule } from '../sessions/sessions.module';
import { PullRequestTouchedDomainEventHandler } from './application/event-handlers/pull-request-touched.domain-event-handler';
import { KeptAnalyticsResolver } from './application/kept-analytics.resolver';
import { ProjectRepositoriesResolver } from './application/project-repositories.resolver';
import { RepositoryWalkResolver } from './application/repository-walk.resolver';
import { WatchedRepositoriesResolver } from './application/watched-repositories.resolver';
import { AddPullRequestCommentCommandHandler } from './commands/add-pull-request-comment/add-pull-request-comment.command-handler';
import { AddPullRequestConversationCommentCommandHandler } from './commands/add-pull-request-conversation-comment/add-pull-request-conversation-comment.command-handler';
import { ClaimDueReconcilesCommandHandler } from './commands/claim-due-reconciles/claim-due-reconciles.command-handler';
import { MergePullRequestCommandHandler } from './commands/merge-pull-request/merge-pull-request.command-handler';
import { MergePullRequestHttpController } from './commands/merge-pull-request/merge-pull-request.http.controller';
import { ReconcilePullRequestsCommandHandler } from './commands/reconcile-pull-requests/reconcile-pull-requests.command-handler';
import { RecordCiFindingsCommandHandler } from './commands/record-ci-findings/record-ci-findings.command-handler';
import { RefreshPullRequestCommandHandler } from './commands/refresh-pull-request/refresh-pull-request.command-handler';
import { SetRepositoryWatchCommandHandler } from './commands/set-repository-watch/set-repository-watch.command-handler';
import { SetRepositoryWatchHttpController } from './commands/set-repository-watch/set-repository-watch.http.controller';
import { StartReviewSessionCommandHandler } from './commands/start-review-session/start-review-session.command-handler';
import { SubmitPullRequestReviewCommandHandler } from './commands/submit-pull-request-review/submit-pull-request-review.command-handler';
import { CiFindingMapper } from './database/ci-finding.mapper';
import { CiFindingOrmEntity } from './database/ci-finding.orm-entity';
import { CiFindingRepository } from './database/ci-finding.repository';
import { PullRequestOrmEntity } from './database/pull-request.orm-entity';
import { PullRequestRepository } from './database/pull-request.repository';
import { PullRequestQueueMapper } from './database/pull-request-queue.mapper';
import { PullRequestRepositorySyncOrmEntity } from './database/pull-request-repository-sync.orm-entity';
import { ReviewSessionOrmEntity } from './database/review-session.orm-entity';
import { ReviewSessionRepository } from './database/review-session.repository';
import { WatchedRepositoryOrmEntity } from './database/watched-repository.orm-entity';
import { WatchedRepositoryRepository } from './database/watched-repository.repository';
import { CiFindingResponseMapper } from './dtos/ci-finding-response.mapper';
import { PullRequestKeptAnalyticsResponseMapper } from './dtos/pull-request-kept-analytics-response.mapper';
import { PullRequestLiveAnalyticsResponseMapper } from './dtos/pull-request-live-analytics-response.mapper';
import { PullRequestQueueResponseMapper } from './dtos/pull-request-queue-response.mapper';
import { PullRequestResponseMapper } from './dtos/pull-request-response.mapper';
import { PullRequestSyncProcessor } from './infrastructure/pull-request-sync.processor';
import { PullRequestSyncJobsAdapter } from './infrastructure/pull-request-sync-jobs.adapter';
import {
  CI_FINDING_REPOSITORY,
  PULL_REQUEST_REPOSITORY,
  PULL_REQUEST_SYNC_JOBS,
  REVIEW_SESSION_REPOSITORY,
  WATCHED_REPOSITORY_REPOSITORY,
} from './pull-requests.di-tokens';
import { PullRequestResource } from './pull-requests.resource';
import { FindPullRequestQueryHandler } from './queries/find-pull-request/find-pull-request.query-handler';
import { FindPullRequestActivityQueryHandler } from './queries/find-pull-request-activity/find-pull-request-activity.query-handler';
import { FindPullRequestAnalyticsHttpController } from './queries/find-pull-request-analytics/find-pull-request-analytics.http.controller';
import { FindPullRequestAnalyticsQueryHandler } from './queries/find-pull-request-analytics/find-pull-request-analytics.query-handler';
import { FindPullRequestCommentsQueryHandler } from './queries/find-pull-request-comments/find-pull-request-comments.query-handler';
import { FindPullRequestFilesQueryHandler } from './queries/find-pull-request-files/find-pull-request-files.query-handler';
import { FindPullRequestsHttpController } from './queries/find-pull-requests/find-pull-requests.http.controller';
import { FindPullRequestsQueryHandler } from './queries/find-pull-requests/find-pull-requests.query-handler';
import { FindWatchedRepositoriesHttpController } from './queries/find-watched-repositories/find-watched-repositories.http.controller';
import { FindWatchedRepositoriesQueryHandler } from './queries/find-watched-repositories/find-watched-repositories.query-handler';

// Static routes before parameterized ones.
const httpControllers = [
  FindPullRequestsHttpController,
  FindPullRequestAnalyticsHttpController,
  FindWatchedRepositoriesHttpController,
  SetRepositoryWatchHttpController,
  MergePullRequestHttpController,
];

const commandHandlers: Provider[] = [
  SetRepositoryWatchCommandHandler,
  RecordCiFindingsCommandHandler,
  SubmitPullRequestReviewCommandHandler,
  AddPullRequestCommentCommandHandler,
  AddPullRequestConversationCommentCommandHandler,
  MergePullRequestCommandHandler,
  StartReviewSessionCommandHandler,
  ClaimDueReconcilesCommandHandler,
  ReconcilePullRequestsCommandHandler,
  RefreshPullRequestCommandHandler,
];

const queryHandlers: Provider[] = [
  FindPullRequestsQueryHandler,
  FindPullRequestQueryHandler,
  FindPullRequestFilesQueryHandler,
  FindPullRequestCommentsQueryHandler,
  FindPullRequestActivityQueryHandler,
  FindWatchedRepositoriesQueryHandler,
  FindPullRequestAnalyticsQueryHandler,
];

/**
 * Pull requests: the queue the Inbox reads, merges in the caller's own name,
 * the watched repositories, GitHub analytics, and the reads, reviews,
 * comments and review sessions the bots' GitHub tools run. Pull requests are
 * GitHub's, read through the `PULL_REQUEST_*` ports; what this module keeps is
 * which repositories a person watches, a copy of their open pull requests the
 * queue is paged from (kept current by GitHub's webhooks and a reconciling
 * sync), the review sessions started from a pull request, the CI findings
 * bots record, and the rules — lanes, what holds a pull request — it sorts
 * them by.
 */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([
      WatchedRepositoryOrmEntity,
      ReviewSessionOrmEntity,
      CiFindingOrmEntity,
      PullRequestOrmEntity,
      PullRequestRepositorySyncOrmEntity,
    ]),
    // The pull-request-sync queue: the tick, the reconciles and the refreshes.
    QueueModule,
    AuthzKernelModule.forFeature([PullRequestResource]),
    GithubModule,
    // Which repositories a project holds, for analytics narrowed to one.
    ProjectsModule,
    // What sessions' logs say about pull requests, for analytics.
    SessionsModule,
  ],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    PullRequestResponseMapper,
    PullRequestQueueMapper,
    PullRequestQueueResponseMapper,
    PullRequestLiveAnalyticsResponseMapper,
    PullRequestKeptAnalyticsResponseMapper,
    CiFindingMapper,
    CiFindingResponseMapper,
    WatchedRepositoriesResolver,
    ProjectRepositoriesResolver,
    RepositoryWalkResolver,
    KeptAnalyticsResolver,
    PullRequestTouchedDomainEventHandler,
    PullRequestSyncProcessor,
    { provide: PULL_REQUEST_REPOSITORY, useClass: PullRequestRepository },
    { provide: PULL_REQUEST_SYNC_JOBS, useClass: PullRequestSyncJobsAdapter },
    { provide: WATCHED_REPOSITORY_REPOSITORY, useClass: WatchedRepositoryRepository },
    { provide: REVIEW_SESSION_REPOSITORY, useClass: ReviewSessionRepository },
    { provide: CI_FINDING_REPOSITORY, useClass: CiFindingRepository },
  ],
})
export class PullRequestsModule {}
