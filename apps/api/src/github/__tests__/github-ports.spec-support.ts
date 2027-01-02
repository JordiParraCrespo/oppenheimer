import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { IssueAccessPort } from '../application/issues/issue-access.port';
import type { PullRequestDirectoryPort } from '../application/pull-requests/pull-request-directory.port';
import type { PullRequestListingPort } from '../application/pull-requests/pull-request-listing.port';
import type { PullRequestReadPort } from '../application/pull-requests/pull-request-read.port';
import type { PullRequestTouchesPort } from '../application/pull-requests/pull-request-touches.port';
import type { PullRequestWritePort } from '../application/pull-requests/pull-request-write.port';
import type { RepositoryAccessPort } from '../application/repositories/repository-access.port';
import type { GithubInstallationRepositoryPort } from '../database/github-installation.repository.port';
import type { GithubTokenRepositoryPort } from '../database/github-token.repository.port';
import type { GithubUserGrantRepositoryPort } from '../database/github-user-grant.repository.port';
import type { GithubAppPort, GithubListRead } from '../infrastructure/github-app.port';
import type { GithubIssuesPort } from '../infrastructure/github-issues.port';
import type { GithubPullsPort } from '../infrastructure/github-pulls.port';
import type { GithubTokensPort } from '../infrastructure/github-tokens.port';
import type { UserTokenSealerPort } from '../infrastructure/user-token-sealer.port';

/**
 * The github module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type GithubInstallationRepositoryFake = PortFake<GithubInstallationRepositoryPort>;

export function githubInstallationRepositoryFake(
  answers: Partial<GithubInstallationRepositoryPort> = {},
): GithubInstallationRepositoryFake {
  const fake = fakeOf<GithubInstallationRepositoryPort>('GithubInstallationRepositoryPort');
  return fake.track({
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    saveReconnect: vi.fn(answers.saveReconnect ?? fake.unexpected('saveReconnect')),
    saveDisconnect: vi.fn(answers.saveDisconnect ?? fake.unexpected('saveDisconnect')),
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findLiveByGithubInstallationId: vi.fn(
      answers.findLiveByGithubInstallationId ?? fake.unexpected('findLiveByGithubInstallationId'),
    ),
    findDisconnectedForOrganization: vi.fn(
      answers.findDisconnectedForOrganization ?? fake.unexpected('findDisconnectedForOrganization'),
    ),
    findOneByIdForTokenMint: vi.fn(
      answers.findOneByIdForTokenMint ?? fake.unexpected('findOneByIdForTokenMint'),
    ),
    namesUserOutside: vi.fn(answers.namesUserOutside ?? fake.unexpected('namesUserOutside')),
    applyStatusChange: vi.fn(answers.applyStatusChange ?? fake.unexpected('applyStatusChange')),
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
  });
}

export type PullRequestTouchesFake = PortFake<PullRequestTouchesPort>;

export function pullRequestTouchesFake(
  answers: Partial<PullRequestTouchesPort> = {},
): PullRequestTouchesFake {
  const fake = fakeOf<PullRequestTouchesPort>('PullRequestTouchesPort');
  return fake.track({ announce: vi.fn(answers.announce ?? fake.unexpected('announce')) });
}

export type GithubAppFake = PortFake<GithubAppPort>;

export function githubAppFake(answers: Partial<GithubAppPort> = {}): GithubAppFake {
  const fake = fakeOf<GithubAppPort>('GithubAppPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    listUserInstallations: vi.fn(
      answers.listUserInstallations ?? fake.unexpected('listUserInstallations'),
    ),
    readOrganizationMembership: vi.fn(
      answers.readOrganizationMembership ?? fake.unexpected('readOrganizationMembership'),
    ),
    refreshUserToken: vi.fn(answers.refreshUserToken ?? fake.unexpected('refreshUserToken')),
    mintInstallationToken: vi.fn(
      answers.mintInstallationToken ?? fake.unexpected('mintInstallationToken'),
    ),
    readInstallation: vi.fn(answers.readInstallation ?? fake.unexpected('readInstallation')),
    listInstallationRepositories: vi.fn(
      answers.listInstallationRepositories ?? fake.unexpected('listInstallationRepositories'),
    ),
    readRepository: vi.fn(answers.readRepository ?? fake.unexpected('readRepository')),
    listRepositoryBranches: vi.fn(
      answers.listRepositoryBranches ?? fake.unexpected('listRepositoryBranches'),
    ),
    mintRepositoryToken: vi.fn(
      answers.mintRepositoryToken ?? fake.unexpected('mintRepositoryToken'),
    ),
  });
}

export type GithubPullsFake = PortFake<GithubPullsPort>;

export function githubPullsFake(answers: Partial<GithubPullsPort> = {}): GithubPullsFake {
  const fake = fakeOf<GithubPullsPort>('GithubPullsPort');
  return fake.track({
    listPullRequests: vi.fn(answers.listPullRequests ?? fake.unexpected('listPullRequests')),
    listOpenPullRequests: vi.fn(
      answers.listOpenPullRequests ?? fake.unexpected('listOpenPullRequests'),
    ),
    walkOpenPullRequests: vi.fn(
      answers.walkOpenPullRequests ?? fake.unexpected('walkOpenPullRequests'),
    ),
    walkOpenPullRequestListing: vi.fn(
      answers.walkOpenPullRequestListing ?? fake.unexpected('walkOpenPullRequestListing'),
    ),
    readPullRequest: vi.fn(answers.readPullRequest ?? fake.unexpected('readPullRequest')),
    listFiles: vi.fn(answers.listFiles ?? fake.unexpected('listFiles')),
    listReviews: vi.fn(answers.listReviews ?? fake.unexpected('listReviews')),
    listReviewComments: vi.fn(answers.listReviewComments ?? fake.unexpected('listReviewComments')),
    listTimeline: vi.fn(answers.listTimeline ?? fake.unexpected('listTimeline')),
    readChecks: vi.fn(answers.readChecks ?? fake.unexpected('readChecks')),
    createReview: vi.fn(answers.createReview ?? fake.unexpected('createReview')),
    createReviewComment: vi.fn(
      answers.createReviewComment ?? fake.unexpected('createReviewComment'),
    ),
    merge: vi.fn(answers.merge ?? fake.unexpected('merge')),
    enableAutoMerge: vi.fn(answers.enableAutoMerge ?? fake.unexpected('enableAutoMerge')),
  });
}

export type GithubUserGrantRepositoryFake = PortFake<GithubUserGrantRepositoryPort>;

export function githubUserGrantRepositoryFake(
  answers: Partial<GithubUserGrantRepositoryPort> = {},
): GithubUserGrantRepositoryFake {
  const fake = fakeOf<GithubUserGrantRepositoryPort>('GithubUserGrantRepositoryPort');
  return fake.track({
    findByUserId: vi.fn(answers.findByUserId ?? fake.unexpected('findByUserId')),
    upsert: vi.fn(answers.upsert ?? fake.unexpected('upsert')),
    replace: vi.fn(answers.replace ?? fake.unexpected('replace')),
    drop: vi.fn(answers.drop ?? fake.unexpected('drop')),
  });
}

export type UserTokenSealerFake = PortFake<UserTokenSealerPort>;

export function userTokenSealerFake(
  answers: Partial<UserTokenSealerPort> = {},
): UserTokenSealerFake {
  const fake = fakeOf<UserTokenSealerPort>('UserTokenSealerPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    seal: vi.fn(answers.seal ?? fake.unexpected('seal')),
    open: vi.fn(answers.open ?? fake.unexpected('open')),
  });
}

export type GithubTokenRepositoryFake = PortFake<GithubTokenRepositoryPort>;

export function githubTokenRepositoryFake(
  answers: Partial<GithubTokenRepositoryPort> = {},
): GithubTokenRepositoryFake {
  const fake = fakeOf<GithubTokenRepositoryPort>('GithubTokenRepositoryPort');
  return fake.track({
    findOwn: vi.fn(answers.findOwn ?? fake.unexpected('findOwn')),
    findOneOwn: vi.fn(answers.findOneOwn ?? fake.unexpected('findOneOwn')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    relabel: vi.fn(answers.relabel ?? fake.unexpected('relabel')),
    recordCheck: vi.fn(answers.recordCheck ?? fake.unexpected('recordCheck')),
    recordRefusal: vi.fn(answers.recordRefusal ?? fake.unexpected('recordRefusal')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    findPins: vi.fn(answers.findPins ?? fake.unexpected('findPins')),
    pin: vi.fn(answers.pin ?? fake.unexpected('pin')),
    unpin: vi.fn(answers.unpin ?? fake.unexpected('unpin')),
    findOwnPage: vi.fn(answers.findOwnPage ?? fake.unexpected('findOwnPage')),
  });
}

export type GithubTokensFake = PortFake<GithubTokensPort>;

export function githubTokensFake(answers: Partial<GithubTokensPort> = {}): GithubTokensFake {
  const fake = fakeOf<GithubTokensPort>('GithubTokensPort');
  return fake.track({
    inspect: vi.fn(answers.inspect ?? fake.unexpected('inspect')),
  });
}

export type PullRequestDirectoryFake = PortFake<PullRequestDirectoryPort>;

export function pullRequestDirectoryFake(
  answers: Partial<PullRequestDirectoryPort> = {},
): PullRequestDirectoryFake {
  const fake = fakeOf<PullRequestDirectoryPort>('PullRequestDirectoryPort');
  return fake.track({
    repositories: vi.fn(answers.repositories ?? fake.unexpected('repositories')),
    repository: vi.fn(answers.repository ?? fake.unexpected('repository')),
    viewerLogin: vi.fn(answers.viewerLogin ?? fake.unexpected('viewerLogin')),
  });
}

export type PullRequestReadFake = PortFake<PullRequestReadPort>;

export function pullRequestReadFake(
  answers: Partial<PullRequestReadPort> = {},
): PullRequestReadFake {
  const fake = fakeOf<PullRequestReadPort>('PullRequestReadPort');
  return fake.track({
    pullRequest: vi.fn(answers.pullRequest ?? fake.unexpected('pullRequest')),
    files: vi.fn(answers.files ?? fake.unexpected('files')),
    reviewComments: vi.fn(answers.reviewComments ?? fake.unexpected('reviewComments')),
    activity: vi.fn(answers.activity ?? fake.unexpected('activity')),
  });
}

export type PullRequestWriteFake = PortFake<PullRequestWritePort>;

export function pullRequestWriteFake(
  answers: Partial<PullRequestWritePort> = {},
): PullRequestWriteFake {
  const fake = fakeOf<PullRequestWritePort>('PullRequestWritePort');
  return fake.track({
    submitReview: vi.fn(answers.submitReview ?? fake.unexpected('submitReview')),
    addComment: vi.fn(answers.addComment ?? fake.unexpected('addComment')),
    merge: vi.fn(answers.merge ?? fake.unexpected('merge')),
    enableAutoMerge: vi.fn(answers.enableAutoMerge ?? fake.unexpected('enableAutoMerge')),
  });
}

export type PullRequestListingFake = PortFake<PullRequestListingPort>;

export function pullRequestListingFake(
  answers: Partial<PullRequestListingPort> = {},
): PullRequestListingFake {
  const fake = fakeOf<PullRequestListingPort>('PullRequestListingPort');
  return fake.track({
    readBudget: vi.fn(answers.readBudget ?? fake.unexpected('readBudget')),
    openPullRequests: vi.fn(answers.openPullRequests ?? fake.unexpected('openPullRequests')),
    walkOpenPullRequests: vi.fn(
      answers.walkOpenPullRequests ?? fake.unexpected('walkOpenPullRequests'),
    ),
    fillListed: vi.fn(answers.fillListed ?? fake.unexpected('fillListed')),
    closedPullRequests: vi.fn(answers.closedPullRequests ?? fake.unexpected('closedPullRequests')),
  });
}

export type RepositoryAccessFake = PortFake<RepositoryAccessPort>;

export function repositoryAccessFake(
  answers: Partial<RepositoryAccessPort> = {},
): RepositoryAccessFake {
  const fake = fakeOf<RepositoryAccessPort>('RepositoryAccessPort');
  return fake.track({
    repositoryOf: vi.fn(answers.repositoryOf ?? fake.unexpected('repositoryOf')),
    mintRepositoryToken: vi.fn(
      answers.mintRepositoryToken ?? fake.unexpected('mintRepositoryToken'),
    ),
  });
}

/** A capped listing GitHub gave to its end; with `stoppedShort`, one it held more of. */
export function listed<T>(items: T[], stoppedShort = false): GithubListRead<T> {
  return { items, stoppedShort };
}

export type IssueAccessFake = PortFake<IssueAccessPort>;

export function issueAccessFake(answers: Partial<IssueAccessPort> = {}): IssueAccessFake {
  const fake = fakeOf<IssueAccessPort>('IssueAccessPort');
  return fake.track({
    issues: vi.fn(answers.issues ?? fake.unexpected('issues')),
    issue: vi.fn(answers.issue ?? fake.unexpected('issue')),
    issueComments: vi.fn(answers.issueComments ?? fake.unexpected('issueComments')),
    createIssue: vi.fn(answers.createIssue ?? fake.unexpected('createIssue')),
    addComment: vi.fn(answers.addComment ?? fake.unexpected('addComment')),
    addAppComment: vi.fn(answers.addAppComment ?? fake.unexpected('addAppComment')),
  });
}

export type GithubIssuesFake = PortFake<GithubIssuesPort>;

export function githubIssuesFake(answers: Partial<GithubIssuesPort> = {}): GithubIssuesFake {
  const fake = fakeOf<GithubIssuesPort>('GithubIssuesPort');
  return fake.track({
    listIssues: vi.fn(answers.listIssues ?? fake.unexpected('listIssues')),
    readIssue: vi.fn(answers.readIssue ?? fake.unexpected('readIssue')),
    listIssueComments: vi.fn(answers.listIssueComments ?? fake.unexpected('listIssueComments')),
    createIssue: vi.fn(answers.createIssue ?? fake.unexpected('createIssue')),
    createIssueComment: vi.fn(answers.createIssueComment ?? fake.unexpected('createIssueComment')),
  });
}
