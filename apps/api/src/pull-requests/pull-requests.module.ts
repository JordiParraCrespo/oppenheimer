import { Module, type Provider } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { GithubModule } from '../github/github.module';
import { ProjectsModule } from '../projects/projects.module';
import { SessionsModule } from '../sessions/sessions.module';
import { KeptAnalyticsResolver } from './application/kept-analytics.resolver';
import { ProjectRepositoriesResolver } from './application/project-repositories.resolver';
import { WatchedRepositoriesResolver } from './application/watched-repositories.resolver';
import { CiFindingMapper } from './ci-finding.mapper';
import { AddPullRequestCommentCommandHandler } from './commands/add-pull-request-comment/add-pull-request-comment.command-handler';
import { AddPullRequestConversationCommentCommandHandler } from './commands/add-pull-request-conversation-comment/add-pull-request-conversation-comment.command-handler';
import { MergePullRequestCommandHandler } from './commands/merge-pull-request/merge-pull-request.command-handler';
import { MergePullRequestHttpController } from './commands/merge-pull-request/merge-pull-request.http.controller';
import { RecordCiFindingsCommandHandler } from './commands/record-ci-findings/record-ci-findings.command-handler';
import { SetRepositoryWatchCommandHandler } from './commands/set-repository-watch/set-repository-watch.command-handler';
import { SetRepositoryWatchHttpController } from './commands/set-repository-watch/set-repository-watch.http.controller';
import { StartReviewSessionCommandHandler } from './commands/start-review-session/start-review-session.command-handler';
import { SubmitPullRequestReviewCommandHandler } from './commands/submit-pull-request-review/submit-pull-request-review.command-handler';
import { CiFindingOrmEntity } from './database/ci-finding.orm-entity';
import { CiFindingRepository } from './database/ci-finding.repository';
import { ReviewSessionOrmEntity } from './database/review-session.orm-entity';
import { ReviewSessionRepository } from './database/review-session.repository';
import { WatchedRepositoryOrmEntity } from './database/watched-repository.orm-entity';
import { WatchedRepositoryRepository } from './database/watched-repository.repository';
import { PullRequestMapper } from './pull-request.mapper';
import { PullRequestKeptAnalyticsMapper } from './pull-request-kept-analytics.mapper';
import {
  CI_FINDING_REPOSITORY,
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
 * which repositories a person watches, the review sessions started from a
 * pull request, the CI findings bots record, and the rules — lanes, what
 * holds a pull request — it sorts them by.
 */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([
      WatchedRepositoryOrmEntity,
      ReviewSessionOrmEntity,
      CiFindingOrmEntity,
    ]),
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
    PullRequestMapper,
    PullRequestKeptAnalyticsMapper,
    CiFindingMapper,
    WatchedRepositoriesResolver,
    ProjectRepositoriesResolver,
    KeptAnalyticsResolver,
    { provide: WATCHED_REPOSITORY_REPOSITORY, useClass: WatchedRepositoryRepository },
    { provide: REVIEW_SESSION_REPOSITORY, useClass: ReviewSessionRepository },
    { provide: CI_FINDING_REPOSITORY, useClass: CiFindingRepository },
  ],
})
export class PullRequestsModule {}
