/**
 * The sync's work, queued: a repository's reconcile, and one pull request's
 * refresh after a webhook. Each is one pending job per what it reads, so a
 * burst of webhooks for one pull request is one read of it.
 */
export interface PullRequestSyncJobsPort {
  reconcile(organizationId: string, githubRepoId: number): Promise<void>;
  refresh(
    organizationId: string,
    githubRepoId: number,
    number: number,
    delayMs: number,
  ): Promise<void>;
}
