import { emptyScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { cacheServiceFake, memoryCacheFake } from '../../../__tests__/cache-fake.spec-support';
import { testId } from '../../../__tests__/ids.spec-support';
import { githubAccessResolverFake } from '../../__tests__/github-collaborators.spec-support';
import { githubPullsFake } from '../../__tests__/github-ports.spec-support';
import { GithubErrors } from '../../domain/github.errors';
import type { GithubCredential, GithubPullsPort } from '../../infrastructure/github-pulls.port';
import type { WorkspaceRepository } from '../pull-requests/pull-request-access.port';
import { PullRequestSourceResolver } from '../pull-requests/pull-request-source.resolver';

/**
 * What the listing specs (`pull-request-access.spec.ts`) do not see of the
 * open read: no credential to read the repository with, and how many times
 * the fallback asks for one. The GraphQL whole path, the REST fallback's
 * answer, the rate-limit short-circuit and a refused listing are proven
 * there, through the listings.
 */
const SCOPE = emptyScope(testId('ana'), testId('org-acme'));
const REPOSITORY: WorkspaceRepository = {
  kind: 'installation',
  installationId: 'inst',
  githubRepoId: 821374923,
  name: 'xrp',
  fullName: 'acme-labs/xrp',
  defaultBranch: 'main',
  private: true,
};

describe('the open pull requests of a repository with no credential to read it', () => {
  it('answers the refusal and asks GitHub nothing', async () => {
    const pulls = githubPullsFake();
    const source = new PullRequestSourceResolver(
      pulls,
      cacheServiceFake(),
      githubAccessResolverFake({
        readCredential: vi
          .fn()
          .mockRejectedValue(new AppError(GithubErrors.INSTALLATION_SUSPENDED)),
      }),
    );

    await expect(source.open(SCOPE, REPOSITORY)).resolves.toEqual({
      ok: false,
      refusal: 'forbidden',
    });
    expect(pulls.listOpenPullRequests).not.toHaveBeenCalled();
    expect(pulls.listPullRequests).not.toHaveBeenCalled();
  });
});

describe('the open pull requests read falling back to REST', () => {
  // The fallback used to resolve the credential a second time, through the
  // same lookup the GraphQL read had just made.
  it('lists with the credential the GraphQL read resolved, asking for it once', async () => {
    const credential: GithubCredential = { token: 'ghs_read', bucket: 'installation:1' };
    const readCredential = vi.fn().mockResolvedValue(credential);
    const pulls = {
      listOpenPullRequests: vi
        .fn()
        .mockRejectedValue(
          new AppError(GithubErrors.UPSTREAM_FAILED, { extensions: { upstreamStatus: 502 } }),
        ),
      listPullRequests: vi.fn().mockResolvedValue([]),
    };
    const source = new PullRequestSourceResolver(
      githubPullsFake(pulls),
      memoryCacheFake(),
      githubAccessResolverFake({ readCredential }),
    );

    const read = await source.open(SCOPE, REPOSITORY);

    expect(read).toMatchObject({ ok: true, credential, whole: [], unfilled: [] });
    expect(readCredential).toHaveBeenCalledTimes(1);
    expect(pulls.listPullRequests).toHaveBeenCalledWith(credential, 'acme-labs/xrp', 'open', 1);
  });
});

/**
 * The stored queue's walk over every open pull request. It used to read the
 * hundred newest and take the rest for closed; now it says where it stopped,
 * and a listing past the stretch resumes there next pass.
 */
describe('the walk over every open pull request', () => {
  const credential: GithubCredential = { token: 'ghs_read', bucket: 'installation:1' };
  const sourceWith = (pulls: Partial<GithubPullsPort>) =>
    new PullRequestSourceResolver(
      githubPullsFake(pulls),
      cacheServiceFake(),
      githubAccessResolverFake({ readCredential: vi.fn().mockResolvedValue(credential) }),
    );

  it('resumes GraphQL at its cursor, and says where the next stretch starts', async () => {
    const walkOpenPullRequests = vi
      .fn<GithubPullsPort['walkOpenPullRequests']>()
      .mockResolvedValue({ pulls: [], next: 'c2' });
    const source = sourceWith({ walkOpenPullRequests });

    const read = await source.walkOpen(SCOPE, REPOSITORY, 'g:c1');

    expect(walkOpenPullRequests).toHaveBeenCalledWith(credential, 'acme-labs/xrp', 'c1', 10);
    expect(read).toMatchObject({ ok: true, next: 'g:c2' });
  });

  it('falls back to REST from its first page, and resumes REST a page early', async () => {
    const walkOpenPullRequestListing = vi
      .fn<GithubPullsPort['walkOpenPullRequestListing']>()
      .mockResolvedValue({ pulls: [], nextPage: 11 });
    const source = sourceWith({
      walkOpenPullRequests: vi
        .fn()
        .mockRejectedValue(
          new AppError(GithubErrors.UPSTREAM_FAILED, { extensions: { upstreamStatus: 502 } }),
        ),
      walkOpenPullRequestListing,
    });

    expect(await source.walkOpen(SCOPE, REPOSITORY, 'g:c1')).toMatchObject({
      ok: true,
      next: 'r:11',
    });
    expect(walkOpenPullRequestListing).toHaveBeenLastCalledWith(credential, 'acme-labs/xrp', 1, 10);

    // A pull request closed meanwhile moves the rest one place up: reading
    // from page 10 again cannot let one slip between the stretches.
    walkOpenPullRequestListing.mockResolvedValue({ pulls: [], nextPage: null });
    expect(await source.walkOpen(SCOPE, REPOSITORY, 'r:11')).toMatchObject({
      ok: true,
      next: null,
    });
    expect(walkOpenPullRequestListing).toHaveBeenLastCalledWith(
      credential,
      'acme-labs/xrp',
      10,
      10,
    );
  });

  it('resumes a REST walk on REST without asking GraphQL, and answers the refusal REST gives', async () => {
    const walkOpenPullRequests = vi.fn<GithubPullsPort['walkOpenPullRequests']>();
    const walkOpenPullRequestListing = vi
      .fn<GithubPullsPort['walkOpenPullRequestListing']>()
      .mockRejectedValue(
        new AppError(GithubErrors.UPSTREAM_FAILED, { extensions: { upstreamStatus: 404 } }),
      );
    const source = sourceWith({ walkOpenPullRequests, walkOpenPullRequestListing });

    expect(await source.walkOpen(SCOPE, REPOSITORY, 'r:3')).toEqual({
      ok: false,
      refusal: 'not_found',
    });
    expect(walkOpenPullRequests).not.toHaveBeenCalled();
    expect(walkOpenPullRequestListing).toHaveBeenCalledWith(credential, 'acme-labs/xrp', 2, 10);
  });

  it('answers a rate limit without asking REST', async () => {
    const walkOpenPullRequestListing = vi.fn<GithubPullsPort['walkOpenPullRequestListing']>();
    const source = sourceWith({
      walkOpenPullRequests: vi
        .fn()
        .mockRejectedValue(
          new AppError(GithubErrors.RATE_LIMITED, { extensions: { upstreamStatus: 429 } }),
        ),
      walkOpenPullRequestListing,
    });

    expect(await source.walkOpen(SCOPE, REPOSITORY, null)).toEqual({
      ok: false,
      refusal: 'rate_limited',
    });
    expect(walkOpenPullRequestListing).not.toHaveBeenCalled();
  });
});
