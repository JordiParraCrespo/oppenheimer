import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { CacheService } from '@oppenheimer/backend-cache';
import { loggedError } from '@oppenheimer/backend-core';
import type { MergeMethod, UserId } from '@oppenheimer/shared';
import { GITHUB_PULLS } from '../../github.di-tokens';
import type { GithubCredential, GithubPullsPort } from '../../infrastructure/github-pulls.port';
import { GithubAccessResolver } from '../credentials/github-access.resolver';
import { GithubMergeRefusedError } from '../github-errors.factory';
import type {
  InstallationPullRequestAddress,
  ReviewSubmission,
  WorkspaceRepository,
} from './pull-request-access.port';
import { openListingKeys } from './pull-request-cache.policy';
import type { PullRequestWritePort } from './pull-request-write.port';

/**
 * Writes through the caller's own user token, on the head commit read just
 * before through the installation; a write that changes what the queue shows
 * forgets the repository's cached open listing, so the next look reads it
 * afresh. Both credentials come from {@link GithubAccessResolver}.
 */
@Injectable()
export class PullRequestWriteResolver implements PullRequestWritePort {
  private readonly logger = new Logger(PullRequestWriteResolver.name);

  constructor(
    @Inject(GITHUB_PULLS)
    private readonly pulls: GithubPullsPort,
    private readonly cache: CacheService,
    private readonly access: GithubAccessResolver,
  ) {}

  async submitReview(
    scope: AccessScope,
    userId: UserId,
    address: InstallationPullRequestAddress,
    review: ReviewSubmission,
  ): Promise<void> {
    const { repository, writer, reader, head } = await this.forWrite(scope, userId, address);
    await this.pulls.createReview(writer, repository.fullName, address.number, {
      ...review,
      commitId: head,
    });
    await this.forget(reader, repository);
  }

  async addComment(
    scope: AccessScope,
    userId: UserId,
    address: InstallationPullRequestAddress,
    comment: { path: string; line: number; side: 'LEFT' | 'RIGHT'; body: string },
  ): Promise<void> {
    const { repository, writer, head } = await this.forWrite(scope, userId, address);
    await this.pulls.createReviewComment(writer, repository.fullName, address.number, {
      ...comment,
      commitId: head,
    });
  }

  async merge(
    scope: AccessScope,
    userId: UserId,
    address: InstallationPullRequestAddress,
    method: MergeMethod,
    expectedHead?: string,
  ): Promise<void> {
    const { repository, writer, reader, head } = await this.forWrite(scope, userId, address);
    if (expectedHead && expectedHead !== head) {
      throw new GithubMergeRefusedError({
        detail: `New commits were pushed to ${repository.fullName}#${address.number} since it was read (${expectedHead.slice(0, 7)} is now ${head.slice(0, 7)}); nothing was merged.`,
      });
    }
    await this.pulls.merge(writer, repository.fullName, address.number, method, head);
    await this.forget(reader, repository);
  }

  async enableAutoMerge(
    scope: AccessScope,
    userId: UserId,
    address: InstallationPullRequestAddress,
    method: MergeMethod,
  ): Promise<boolean> {
    const { repository, writer, reader, head, nodeId } = await this.forWrite(
      scope,
      userId,
      address,
    );
    const enabled = await this.pulls.enableAutoMerge(writer, nodeId, method, head);
    await this.forget(reader, repository);
    return enabled;
  }

  /** The repository, the caller's own token and the head commit a write lands on. */
  private async forWrite(
    scope: AccessScope,
    userId: UserId,
    address: InstallationPullRequestAddress,
  ) {
    const repository = await this.access.repositoryOf(scope, address);
    const writer = await this.access.writeCredential(userId, address);
    const credential = await this.access.readCredential(scope, address);
    const pull = await this.pulls.readPullRequest(credential, repository.fullName, address.number);
    return { repository, writer, reader: credential, head: pull.headSha, nodeId: pull.nodeId };
  }

  /**
   * GitHub already took the write, so a Redis that is down does not fail it: a
   * caller told it failed would send the review again. The listing then stays
   * until it expires.
   */
  private async forget(
    credential: GithubCredential,
    repository: WorkspaceRepository,
  ): Promise<void> {
    const keys = openListingKeys(credential, repository);
    try {
      await Promise.all([this.cache.del(keys.graph), this.cache.del(keys.rest)]);
    } catch (error) {
      this.logger.warn({
        message: 'A cached open pull requests listing was not forgotten after a write',
        repository: repository.fullName,
        error: loggedError(error),
      });
    }
  }
}
