import { generateKeyPairSync } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { CapabilitiesService, systemClock } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import type { GithubListRead } from '../github-app.port';
import { type GithubFetch, GithubHttp } from '../github-http.adapter';
import { GithubIssuesAdapter } from '../github-issues.adapter';
import { GithubPullsAdapter } from '../github-pulls.adapter';
import { GithubRestAdapter } from '../github-rest.adapter';
import { GithubTokensAdapter } from '../github-tokens.adapter';

/**
 * Every listing reads a bounded number of GitHub's pages. The regression: at
 * the bound the pages read passed for the whole list, so a repository, a file
 * or a comment past it looked as if it did not exist. Each listing is read
 * with GitHub holding exactly what is read, and one page more.
 */

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const CREDENTIAL = { token: 'ghs_held', bucket: 'installation:7' as const };
const REPO = 'acme/api';
const AT = '2026-10-01T00:00:00Z';
const ana = { login: 'ana' };

/** GitHub holding `pages` pages of `item`, one each unless told, at every listing, and one object everywhere else. */
function githubHolding(
  pages: number,
  item: object,
  { wrap, perPage = 1 }: { wrap?: string; perPage?: number } = {},
) {
  const impl: GithubFetch = async (input) => {
    const url = new URL(String(input));
    if (!url.searchParams.has('per_page')) {
      return Response.json({
        ...{ id: 7, full_name: REPO, default_branch: 'main', login: 'ana' },
        ...{ token: 'ghs_held', expires_at: '2099-01-01T00:00:00Z', access_token: 'ghu_ana' },
      });
    }
    const items = Array.from({ length: perPage }, () => item);
    const page = Number(url.searchParams.get('page') ?? '1');
    const next = new URL(url);
    next.searchParams.set('page', String(page + 1));
    return Response.json(wrap ? { [wrap]: items } : items, {
      headers: page < pages ? { link: `<${next}>; rel="next"` } : {},
    });
  };
  const config = new ConfigService({
    'githubApp.appId': '1234567',
    'githubApp.privateKey': privateKey,
    'githubApp.clientId': 'Iv1.abc',
    'githubApp.clientSecret': 'shhh',
    'githubApp.apiBaseUrl': 'https://api.github.com',
    'githubApp.oauthBaseUrl': 'https://github.com',
  });
  const http = new GithubHttp(config, impl);
  return {
    app: new GithubRestAdapter(
      config,
      new CapabilitiesService({ github_app: true }),
      http,
      systemClock,
    ),
    pulls: new GithubPullsAdapter(http),
    issues: new GithubIssuesAdapter(http),
    tokens: new GithubTokensAdapter(http),
  };
}

interface Listing {
  name: string;
  pages: number;
  item: object;
  wrap?: string;
  read: (github: ReturnType<typeof githubHolding>) => Promise<GithubListRead<unknown>>;
}

const comment = { id: 1, body: 'nit', user: ana, created_at: AT };

const LISTINGS: Listing[] = [
  {
    name: 'what a person’s own token opens',
    pages: 10,
    item: { id: 1, name: 'api', full_name: REPO, default_branch: 'main', private: true },
    read: async ({ tokens }) => {
      const { repositories, stoppedShort } = await tokens.inspect('github_pat_not_real');
      return { items: repositories, stoppedShort };
    },
  },
  {
    name: 'an installation’s repositories',
    pages: 100,
    item: { id: 7, name: 'api', full_name: REPO, default_branch: 'main', private: true },
    wrap: 'repositories',
    read: ({ app }) => app.listInstallationRepositories(7),
  },
  {
    name: 'a repository’s branches',
    pages: 100,
    item: { name: 'main', commit: { sha: 'aaa' } },
    read: ({ app }) => app.listRepositoryBranches(7, 42),
  },
  {
    name: 'the installations a person reaches',
    pages: 100,
    item: { id: 7 },
    wrap: 'installations',
    read: async ({ app }) => (await app.listUserInstallations('code')).installations,
  },
  {
    name: 'a pull request’s files',
    pages: 30,
    item: { filename: 'a.ts', status: 'modified', additions: 1, deletions: 0 },
    read: ({ pulls }) => pulls.listFiles(CREDENTIAL, REPO, 1),
  },
  {
    name: 'a pull request’s reviews',
    pages: 30,
    item: { id: 1, user: ana, state: 'APPROVED', submitted_at: AT },
    read: ({ pulls }) => pulls.listReviews(CREDENTIAL, REPO, 1),
  },
  {
    name: 'a pull request’s line comments',
    pages: 30,
    item: { ...comment, path: 'a.ts', line: 1 },
    read: ({ pulls }) => pulls.listReviewComments(CREDENTIAL, REPO, 1),
  },
  {
    name: 'a conversation’s timeline',
    pages: 10,
    item: { ...comment, event: 'commented' },
    read: ({ pulls }) => pulls.listTimeline(CREDENTIAL, REPO, 1),
  },
  {
    name: 'an issue’s comments',
    pages: 30,
    item: comment,
    read: ({ issues }) => issues.listIssueComments(CREDENTIAL, REPO, 1),
  },
  {
    name: 'a repository’s issues, more asked for than the pages held',
    pages: 10,
    item: { number: 1, title: 'x', state: 'open', html_url: 'x', created_at: AT, updated_at: AT },
    read: ({ issues }) =>
      issues.listIssues(
        CREDENTIAL,
        REPO,
        { state: 'open', labels: [], assignee: null, creator: null },
        50,
      ),
  },
];

describe('a listing GitHub holds more of than is read', () => {
  it.each(LISTINGS)(
    '$name: whole at the bound, and stopped short a page past it',
    async (listing) => {
      const atBound = await listing.read(githubHolding(listing.pages, listing.item, listing));
      const past = await listing.read(githubHolding(listing.pages + 1, listing.item, listing));

      expect([atBound.items.length, atBound.stoppedShort]).toEqual([listing.pages, false]);
      expect([past.items.length, past.stoppedShort]).toEqual([listing.pages, true]);
    },
  );

  // GitHub ends the list there with no next page, so the count is all that says it.
  it.each([
    [29, false],
    [30, true],
  ])('reads %i full pages of a pull request’s files as stopped short: %s', async (pages, short) => {
    const file = { filename: 'a.ts', status: 'modified', additions: 1, deletions: 0 };
    const { pulls } = githubHolding(pages, file, { perPage: 100 });

    await expect(pulls.listFiles(CREDENTIAL, REPO, 1)).resolves.toMatchObject({
      stoppedShort: short,
    });
  });
});
