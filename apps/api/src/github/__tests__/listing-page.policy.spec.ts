import { describe, expect, it } from 'vitest';
import { GithubInstallationResponseMapper } from '../dtos/github-installation-response.mapper';
import { GithubTokenResponseMapper } from '../dtos/github-token-response.mapper';
import type { GithubBranch, GithubRepository } from '../infrastructure/github-app.port';
import { listed } from './github-ports.spec-support';

/**
 * GitHub searches neither an installation's repositories nor a repository's
 * branches, so the API pages and searches the listing it read whole. These pin
 * what a picker relies on: the search is literal, the total counts what the
 * search kept, the ids a picker holds come back off the page, and the default
 * branch is on the first page whatever GitHub's order.
 */

function repository(githubRepoId: number, fullName: string): GithubRepository {
  return {
    githubRepoId,
    name: fullName.split('/')[1] ?? fullName,
    fullName,
    defaultBranch: 'main',
    private: false,
    archived: false,
    pushedAt: null,
  };
}

function branch(name: string): GithubBranch {
  return { name, commitSha: `sha-${name}`, protected: false };
}

const mapper = new GithubInstallationResponseMapper();

const REPOSITORIES = listed([
  repository(1, 'acme/api'),
  repository(2, 'acme/web'),
  repository(3, 'acme/100%_done'),
  repository(4, 'acme/API-docs'),
]);

describe('a page of an installation repository listing', () => {
  it('searches the full name case-insensitively and counts what the search kept', () => {
    const page = mapper.toRepositoryPage(REPOSITORIES, { q: 'api', page: 1, limit: 1 });

    expect(page.data.map((row) => row.fullName)).toEqual(['acme/api']);
    expect(page.meta).toEqual({
      total: 2,
      page: 1,
      limit: 1,
      totalPages: 2,
      stoppedShort: false,
    });
  });

  it('reads % and _ as themselves, not as wildcards', () => {
    const page = mapper.toRepositoryPage(REPOSITORIES, { q: '%_', page: 1, limit: 50 });

    expect(page.data.map((row) => row.githubRepoId)).toEqual([3]);
  });

  it('answers the ids a picker holds wherever they fall, and leaves out ids it does not cover', () => {
    const page = mapper.toRepositoryPage(REPOSITORIES, { ids: [4, 2, 99], page: 1, limit: 1 });

    expect(page.meta.total).toBe(2);
    expect(page.data.map((row) => row.githubRepoId)).toEqual([2]);
  });

  it('cuts the later pages in the listing order', () => {
    const page = mapper.toRepositoryPage(REPOSITORIES, { page: 2, limit: 3 });

    expect(page.data.map((row) => row.githubRepoId)).toEqual([4]);
    expect(page.meta.totalPages).toBe(2);
  });
});

describe('a listing GitHub holds more of than is read', () => {
  it('says so on every page of repositories and of branches', () => {
    const repositories = mapper.toRepositoryPage(listed([repository(1, 'acme/api')], true), {
      page: 1,
      limit: 50,
    });
    const branches = mapper.toBranchPage(
      { ...listed([branch('main')], true), defaultBranch: 'main' },
      { page: 1, limit: 50 },
    );

    expect(repositories.meta).toMatchObject({ total: 1, stoppedShort: true });
    expect(branches.meta).toMatchObject({ total: 1, stoppedShort: true });
  });
});

describe('a page of a repository branch listing', () => {
  it('puts the default branch first, so the first page offers it', () => {
    const page = mapper.toBranchPage(
      { ...listed([branch('a'), branch('b'), branch('trunk')]), defaultBranch: 'trunk' },
      { page: 1, limit: 2 },
    );

    expect(page.data.map((row) => [row.name, row.isDefault])).toEqual([
      ['trunk', true],
      ['a', false],
    ]);
    expect(page.meta.total).toBe(3);
  });

  it('searches the branch names', () => {
    const page = mapper.toBranchPage(
      {
        ...listed([branch('feat/Login'), branch('fix/login-race'), branch('main')]),
        defaultBranch: 'main',
      },
      { q: 'LOGIN', page: 1, limit: 50 },
    );

    expect(page.data.map((row) => row.name)).toEqual(['feat/Login', 'fix/login-race']);
  });
});

describe('a page of the repositories a person’s tokens read', () => {
  // Read from two tokens' stored lists, joined in no order. Regression: pages
  // that repeat a repository or lose one, or a total that counts the page.
  it('walks every repository once, by name, and counts them all', () => {
    const stored = Array.from({ length: 250 }, (_, index) => ({
      ...repository(index + 1, `acme/repo-${String(249 - index).padStart(3, '0')}`),
      tokenId: 'token-1',
      pinned: false,
    }));
    const tokens = new GithubTokenResponseMapper();

    const pages = [1, 2, 3].map((page) =>
      tokens.toReadsPage(listed(stored, true), { page, limit: 100 }),
    );

    const walked = pages.flatMap((page) => page.data.map((row) => row.fullName));
    expect(walked).toEqual(stored.map((row) => row.fullName).reverse());
    expect(pages[0].meta).toMatchObject({ total: 250, totalPages: 3, stoppedShort: true });
  });
});
