import type { OrganizationId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import type {
  PullRequestSnapshot,
  WorkspaceRepository,
} from '../../github/application/pull-requests/pull-request-access.port';
import type { GithubPullRequestDetail } from '../../github/infrastructure/github-pulls.port';
import type { StoredPullRequest } from '../database/pull-request.repository.port';

/** The workspace and repository the stored queue's specs read and write. */
export const ORG = testId<OrganizationId>('00000000-0000-4000-8000-0000000000aa');
export const INSTALLATION = '00000000-0000-4000-8000-0000000000bb';
export const REPO = 42;

export const repositoryOf = (githubRepoId = REPO): WorkspaceRepository => ({
  kind: 'installation',
  installationId: INSTALLATION,
  githubRepoId,
  name: 'api',
  fullName: 'acme/api',
  defaultBranch: 'main',
  private: true,
});

/** An open pull request as GitHub answers it whole: two files, passing checks, no review. */
export function openSnapshot(
  number: number,
  pull: Partial<GithubPullRequestDetail> = {},
  repository = repositoryOf(),
): PullRequestSnapshot {
  return {
    repository,
    pull: {
      number,
      title: `Change ${number}`,
      htmlUrl: `https://github.com/acme/api/pull/${number}`,
      authorLogin: 'bo',
      authorIsBot: false,
      draft: false,
      state: 'open',
      merged: false,
      mergedAt: null,
      headRef: `change-${number}`,
      headSha: `sha${number}`,
      baseRef: 'main',
      createdAt: '2026-12-18T12:00:00Z',
      updatedAt: '2026-12-19T09:00:00Z',
      closedAt: null,
      requestedReviewers: [],
      nodeId: `PR_${number}`,
      body: '',
      additions: 10,
      deletions: 2,
      changedFiles: 2,
      mergeable: true,
      mergeableState: 'clean',
      fromFork: false,
      ...pull,
    },
    files: { value: ['src/a.ts', 'src/b.ts'], refusal: null },
    checks: {
      value: { state: 'passing', total: 1, passed: 1, failed: 0, pending: 0 },
      refusal: null,
    },
    reviews: { value: [], refusal: null },
  };
}

/** A stored row, open, as a reconcile at `syncedAt` wrote it. */
export function storedPull(
  number: number,
  over: Partial<StoredPullRequest> = {},
): StoredPullRequest {
  return {
    organizationId: ORG,
    address: { kind: 'installation', installationId: INSTALLATION, githubRepoId: REPO },
    repository: 'acme/api',
    number,
    title: `Change ${number}`,
    authorLogin: 'bo',
    headRef: `change-${number}`,
    headSha: `sha${number}`,
    draft: false,
    requestedReviewers: [],
    lane: 'quick',
    laneReason: { code: 'small_change', lines: 12, files: 2 },
    additions: 10,
    deletions: 2,
    checks: 'passing',
    blocker: null,
    mergeable: true,
    gaps: [],
    htmlUrl: `https://github.com/acme/api/pull/${number}`,
    openedAt: new Date('2026-12-18T12:00:00Z'),
    githubUpdatedAt: new Date('2026-12-19T09:00:00Z'),
    closedAt: null,
    syncedAt: new Date('2026-12-19T09:30:00Z'),
    readAt: new Date('2026-12-19T09:30:00Z'),
    ...over,
  };
}
