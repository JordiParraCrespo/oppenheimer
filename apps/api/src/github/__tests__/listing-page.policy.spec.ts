import { describe, expect, it } from 'vitest';
import { GithubInstallationMapper } from '../github-installation.mapper';
import type { GithubBranch, GithubRepository } from '../infrastructure/github-app.port';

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

const mapper = new GithubInstallationMapper();

const REPOSITORIES = [
  repository(1, 'acme/api'),
  repository(2, 'acme/web'),
  repository(3, 'acme/100%_done'),
  repository(4, 'acme/API-docs'),
];

describe('a page of an installation repository listing', () => {
  it('searches the full name case-insensitively and counts what the search kept', () => {
    const page = mapper.toRepositoryPage(REPOSITORIES, { q: 'api', page: 1, limit: 1 });

    expect(page.data.map((row) => row.fullName)).toEqual(['acme/api']);
    expect(page.meta).toEqual({ total: 2, page: 1, limit: 1, totalPages: 2 });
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

describe('a page of a repository branch listing', () => {
  it('puts the default branch first, so the first page offers it', () => {
    const page = mapper.toBranchPage(
      { branches: [branch('a'), branch('b'), branch('trunk')], defaultBranch: 'trunk' },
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
        branches: [branch('feat/Login'), branch('fix/login-race'), branch('main')],
        defaultBranch: 'main',
      },
      { q: 'LOGIN', page: 1, limit: 50 },
    );

    expect(page.data.map((row) => row.name)).toEqual(['feat/Login', 'fix/login-race']);
  });
});
