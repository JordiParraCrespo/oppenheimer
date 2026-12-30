export const WATCHED_REPOSITORY_REPOSITORY = Symbol('WATCHED_REPOSITORY_REPOSITORY');
export const REVIEW_SESSION_REPOSITORY = Symbol('REVIEW_SESSION_REPOSITORY');
export const CI_FINDING_REPOSITORY = Symbol('CI_FINDING_REPOSITORY');
/** `PullRequestRepositoryPort`: the stored open pull requests of watched repositories, and their sync. */
export const PULL_REQUEST_REPOSITORY = Symbol('PULL_REQUEST_REPOSITORY');
/** `PullRequestSyncJobsPort`: a repository's reconcile and a pull request's refresh, queued. */
export const PULL_REQUEST_SYNC_JOBS = Symbol('PULL_REQUEST_SYNC_JOBS');
