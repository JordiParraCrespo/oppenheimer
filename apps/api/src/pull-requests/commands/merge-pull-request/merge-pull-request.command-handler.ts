import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { PullRequestWritePort } from '../../../github/application/pull-request-write.port';
import { PULL_REQUEST_WRITES } from '../../../github/github.di-tokens';
import { requireApp } from '../../application/app-address.policy';
import type { PullRequestRepositoryPort } from '../../database/pull-request.repository.port';
import { PULL_REQUEST_REPOSITORY } from '../../pull-requests.di-tokens';
import { MergePullRequestCommand } from './merge-pull-request.command';

/**
 * Merges in the caller's own name, at the head they saw. GitHub's branch rules
 * are the gate: a refusal is `GITHUB_014`, and nothing is bypassed or retried.
 * Once GitHub has merged it, the stored row is closed at once, so the queue
 * does not list it as open until a webhook or the next reconcile says so.
 */
@CommandHandler(MergePullRequestCommand)
export class MergePullRequestCommandHandler
  implements ICommandHandler<MergePullRequestCommand, void>
{
  constructor(
    @Inject(PULL_REQUEST_WRITES)
    private readonly writes: PullRequestWritePort,
    @Inject(PULL_REQUEST_REPOSITORY)
    private readonly pulls: PullRequestRepositoryPort,
  ) {}

  async execute({
    scope,
    address,
    method,
    expectedHeadSha,
  }: MergePullRequestCommand): Promise<void> {
    const app = requireApp(address);
    await this.writes.merge(scope, scope.userId, app, method, expectedHeadSha);
    if (scope.organizationId) {
      await this.pulls.close(scope.organizationId, app.githubRepoId, app.number, new Date());
    }
  }
}
