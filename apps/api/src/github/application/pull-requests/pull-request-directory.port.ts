import type { AccessScope } from '@oppenheimer/backend-authz';
import type { GithubRefusal } from '../../infrastructure/github-pulls.port';
import type { WorkspaceRepository } from './pull-request-access.port';

/**
 * Which repositories the Pull requests area may read for the caller, and who
 * the caller is on GitHub: what the queue and the figures sort by.
 */
export interface PullRequestDirectoryPort {
  /** Every repository the workspace's usable installations cover, then the ones only the caller's tokens open. */
  repositories(scope: AccessScope): Promise<WorkspaceRepository[]>;
  /**
   * One of them by GitHub's id, or why it cannot be read: `not_found` when
   * the caller no longer reaches it, else what GitHub refused the list with.
   */
  repository(
    scope: AccessScope,
    githubRepoId: number,
  ): Promise<WorkspaceRepository | GithubRefusal>;
  /** The caller's GitHub login: their stored grant's, or the account of a personal installation they connected. */
  viewerLogin(scope: AccessScope): Promise<string | null>;
}
