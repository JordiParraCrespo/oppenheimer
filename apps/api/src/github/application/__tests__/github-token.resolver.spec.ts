import { Logger } from '@nestjs/common';
import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { Option } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { githubTokenRepositoryFake } from '../../__tests__/github-ports.spec-support';
import type {
  GithubTokenRecord,
  GithubTokenRepositoryPort,
} from '../../database/github-token.repository.port';
import { GithubErrors } from '../../domain/github.errors';
import type {
  GithubTokenInspection,
  GithubTokensPort,
} from '../../infrastructure/github-tokens.port';
import type { UserTokenSealerPort } from '../../infrastructure/user-token-sealer.port';
import { GithubTokenResolver } from '../credentials/github-token.resolver';

/**
 * A person's own tokens: what is kept when one is added or checked, and which
 * one reads a repository. The choice itself is `token-key.policy.spec.ts`; this
 * proves the resolver feeds it the person's own tokens and pins, and that a
 * secret is opened only into a credential.
 */
const NOW = new Date('2026-10-26T12:00:00Z');

const repository = (githubRepoId: number, fullName: string, archived = false) => ({
  githubRepoId,
  name: fullName.split('/')[1] as string,
  fullName,
  defaultBranch: 'main',
  private: true,
  archived,
});

function record(id: string, repositories: ReturnType<typeof repository>[]): GithubTokenRecord {
  return {
    id,
    userId: testId('ana'),
    label: id,
    kind: 'fine_grained',
    githubUserId: 583231,
    login: 'ana-dev',
    tokenSealed: Buffer.from(`sealed:${id}`),
    scopes: null,
    expiresAt: null,
    repositories,
    stoppedShort: false,
    checkedAt: NOW,
    refusedAt: null,
    createdAt: new Date('2026-10-01T00:00:00Z'),
  };
}

const INSPECTION: GithubTokenInspection = {
  kind: 'fine_grained',
  githubUserId: 583231,
  login: 'ana-dev',
  scopes: null,
  expiresAt: new Date('2027-01-24T00:00:00Z'),
  repositories: [{ ...repository(7, 'acme-labs/billing'), pushedAt: null }],
  stoppedShort: false,
};

function build(
  options: {
    tokens?: GithubTokenRecord[];
    pins?: { githubRepoId: number; tokenId: string }[];
    inspect?: GithubTokensPort['inspect'];
    configured?: boolean;
    /** The tokens sealed under a key the server no longer has. */
    unopenable?: string[];
  } = {},
) {
  const store = githubTokenRepositoryFake({
    findOwn: vi.fn().mockResolvedValue(options.tokens ?? []),
    findOneOwn: vi.fn(async (_userId: string, id: string) =>
      Option(options.tokens?.find((t) => t.id === id)),
    ),
    insert: vi.fn().mockResolvedValue({ id: 'new-token' }),
    relabel: vi.fn(),
    recordCheck: vi.fn().mockResolvedValue(true),
    recordRefusal: vi.fn(),
    delete: vi.fn(),
    findPins: vi.fn().mockResolvedValue(options.pins ?? []),
    pin: vi.fn(),
    unpin: vi.fn(),
  });
  const github = { inspect: vi.fn(options.inspect ?? (async () => INSPECTION)) };
  const sealer: UserTokenSealerPort = {
    isConfigured: () => options.configured ?? true,
    seal: (plaintext) => Buffer.from(`sealed:${plaintext}`),
    open: (sealed) => {
      const secret = sealed.toString().replace(/^sealed:/, '');
      if (options.unopenable?.includes(secret)) throw new Error('Sealed under another key');
      return secret;
    },
  };
  const clock = new FakeClock(Time.fromDate(NOW));
  return {
    clock,
    resolver: new GithubTokenResolver(store, github, sealer, clock),
    store,
    github,
  };
}

const refused = () => new AppError(GithubErrors.TOKEN_REFUSED, { detail: 'Bad credentials' });

describe('adding a token', () => {
  it('keeps it sealed with what GitHub said it opens', async () => {
    const { resolver, store } = build();

    const id = await resolver.add(testId('ana'), 'acme: billing', 'github_pat_secret', NOW);

    expect(id).toBe('new-token');
    const kept = store.insert.mock.calls[0]?.[0] as Parameters<
      GithubTokenRepositoryPort['insert']
    >[0];
    expect(kept.tokenSealed.toString()).toBe('sealed:github_pat_secret');
    expect(kept.repositories.map((r) => r.fullName)).toEqual(['acme-labs/billing']);
    expect(kept.expiresAt).toEqual(INSPECTION.expiresAt);
  });

  it('keeps nothing from a token GitHub refuses', async () => {
    const { resolver, store } = build({ inspect: async () => Promise.reject(refused()) });

    await expect(resolver.add(testId('ana'), 'typo', 'ghp_nope', NOW)).rejects.toMatchObject({
      code: 'GITHUB_018',
    });
    expect(store.insert).not.toHaveBeenCalled();
  });

  it('refuses a label the person already uses, with GITHUB_020', async () => {
    const { resolver, store } = build();
    store.insert.mockResolvedValue('label_taken');

    await expect(
      resolver.add(testId('ana'), 'acme', 'github_pat_secret', NOW),
    ).rejects.toMatchObject({
      code: 'GITHUB_020',
    });
  });

  it('refuses with GITHUB_021 and asks GitHub nothing when there is no key to seal with', async () => {
    const { resolver, github } = build({ configured: false });

    await expect(
      resolver.add(testId('ana'), 'acme', 'github_pat_secret', NOW),
    ).rejects.toMatchObject({
      code: 'GITHUB_021',
    });
    expect(github.inspect).not.toHaveBeenCalled();
  });
});

describe('checking a token again', () => {
  // Marked refused, it stops being chosen; another token that opens the same
  // repositories reads them instead.
  it('marks a token GitHub now refuses, and answers the refusal', async () => {
    const { resolver, store } = build({
      tokens: [record('t1', [repository(7, 'acme-labs/billing')])],
      inspect: async () => Promise.reject(refused()),
    });

    await expect(resolver.recheck(testId('ana'), 't1', NOW)).rejects.toMatchObject({
      code: 'GITHUB_018',
    });
    expect(store.recordRefusal).toHaveBeenCalledWith('ana', 't1', NOW);
    expect(store.recordCheck).not.toHaveBeenCalled();
  });

  // GITHUB_USER_TOKEN_KEY was replaced: checking the token again was a 500 that said nothing.
  // Nothing is marked: the old key may come back, and GitHub refused nothing.
  it('answers GITHUB_018 for a token it cannot open, asking GitHub and writing nothing', async () => {
    const { resolver, store, github } = build({
      tokens: [record('t1', [repository(7, 'acme-labs/billing')])],
      unopenable: ['t1'],
    });

    await expect(resolver.recheck(testId('ana'), 't1', NOW)).rejects.toMatchObject({
      code: 'GITHUB_018',
      detail: expect.stringContaining('remove it and add it again'),
    });
    expect(github.inspect).not.toHaveBeenCalled();
    expect(store.recordRefusal).not.toHaveBeenCalled();
    expect(store.recordCheck).not.toHaveBeenCalled();
  });

  it('is GITHUB_019 for a token that is not the person’s', async () => {
    const { resolver, github } = build();

    await expect(resolver.recheck(testId('ana'), 'someone-elses', NOW)).rejects.toMatchObject({
      code: 'GITHUB_019',
    });
    expect(github.inspect).not.toHaveBeenCalled();
  });
});

describe('pinning a token to a repository', () => {
  it('refuses, with GITHUB_023, a token that does not open the repository', async () => {
    const { resolver, store } = build({ tokens: [record('t1', [repository(7, 'acme/a')])] });

    await expect(resolver.pin(testId('ana'), 8, 't1')).rejects.toMatchObject({
      code: 'GITHUB_023',
    });
    expect(store.pin).not.toHaveBeenCalled();
  });

  it('keeps the pin when the token opens the repository', async () => {
    const { resolver, store } = build({ tokens: [record('t1', [repository(7, 'acme/a')])] });

    await resolver.pin(testId('ana'), 7, 't1');

    expect(store.pin).toHaveBeenCalledWith('ana', { githubRepoId: 7, tokenId: 't1' });
  });
});

describe('the repositories a person’s tokens open', () => {
  it('lists each once, with the token that reads it, and leaves archived ones out', async () => {
    const orgWide = record('org-wide', [
      repository(1, 'acme/a'),
      repository(2, 'acme/b'),
      repository(3, 'acme/old', true),
    ]);
    const oneRepo = record('one-repo', [repository(2, 'acme/b')]);
    const { resolver } = build({ tokens: [orgWide, oneRepo] });

    const { items: listed, stoppedShort } = await resolver.repositoriesOf(testId('ana'), NOW);

    expect(listed.map((r) => [r.fullName, r.tokenId])).toEqual([
      ['acme/a', 'org-wide'],
      ['acme/b', 'one-repo'],
    ]);
    expect(stoppedShort).toBe(false);
  });

  it('says which repository is read through a pin', async () => {
    const orgWide = record('org-wide', [repository(2, 'acme/b'), repository(1, 'acme/a')]);
    const oneRepo = record('one-repo', [repository(2, 'acme/b')]);
    const { resolver } = build({
      tokens: [orgWide, oneRepo],
      pins: [{ githubRepoId: 2, tokenId: 'org-wide' }],
    });

    const [b] = (await resolver.repositoriesOf(testId('ana'), NOW)).items;

    expect(b).toMatchObject({ fullName: 'acme/b', tokenId: 'org-wide', pinned: true });
  });
});

// Regression: a repository past the thousand a check keeps was refused as one the token does not open.
describe('a token that opens more than a check keeps', () => {
  const cut = { ...record('wide', [repository(7, 'acme/a')]), stoppedShort: true };

  it('says the list is not all of it, whichever token it is', async () => {
    const whole = record('whole', [repository(9, 'acme/c')]);
    const { resolver } = build({ tokens: [whole, cut] });

    expect((await resolver.repositoriesOf(testId('ana'), NOW)).stoppedShort).toBe(true);
  });

  it('names the limit when it refuses a repository that may be past it', async () => {
    const { resolver } = build({ tokens: [cut] });
    const past = { code: 'GITHUB_023', detail: expect.stringContaining('1000 pushed to last') };

    await expect(resolver.pin(testId('ana'), 8, 'wide')).rejects.toMatchObject(past);
    await expect(resolver.repositoryOf(testId('ana'), 8, NOW)).rejects.toMatchObject(past);
  });
});

describe('the credential that reads a repository', () => {
  it('opens the chosen token, counts it against the person and caches under the token', async () => {
    const { resolver } = build({
      tokens: [
        record('org-wide', [repository(1, 'acme/a'), repository(2, 'acme/b')]),
        record('one-repo', [repository(2, 'acme/b')]),
      ],
    });

    expect(await resolver.credentialFor(testId('ana'), 2, NOW)).toMatchObject({
      token: 'one-repo',
      bucket: 'user:583231',
      cacheScope: 'token:one-repo',
    });
  });

  // GitHub revoking a token is found by a read, not by a check: marked there,
  // the next read is made with another token that opens the repository.
  it('marks the token refused when a read with it gets a 401', async () => {
    const { resolver, store, clock } = build({
      tokens: [record('t1', [repository(7, 'acme/a')])],
    });

    const credential = await resolver.credentialFor(testId('ana'), 7, NOW);
    const refusedAt = clock.advance(Duration.minutes(1)).toDate();
    await credential.onUnauthorized?.();

    expect(store.recordRefusal).toHaveBeenCalledWith('ana', 't1', refusedAt);
  });

  it('passes over the tokens it cannot open, pinned or not, for the next that opens it, writing nothing', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { resolver, store } = build({
      tokens: [
        record('pinned', [repository(7, 'acme/a'), repository(8, 'acme/b')]),
        record('narrowest', [repository(7, 'acme/a')]),
        record('added-since', [repository(7, 'acme/a'), repository(9, 'acme/c')]),
      ],
      pins: [{ githubRepoId: 7, tokenId: 'pinned' }],
      unopenable: ['pinned', 'narrowest'],
    });

    expect(await resolver.credentialFor(testId('ana'), 7, NOW)).toMatchObject({
      token: 'added-since',
    });
    expect(store.recordRefusal).not.toHaveBeenCalled();
    expect([store.findOwn, store.findPins].map((read) => read.mock.calls.length)).toEqual([1, 1]);
    // A second read, as every reconcile makes, says nothing more.
    await resolver.credentialFor(testId('ana'), 7, NOW);
    // Which token and why, and never what it was sealed as.
    expect(warn.mock.calls.map(([line]) => line)).toEqual(
      ['pinned', 'narrowest'].map((tokenId) => ({
        message: 'A GitHub token could not be opened; the person must add it again',
        userId: 'ana',
        tokenId,
        reason: 'Sealed under another key',
      })),
    );
    warn.mockRestore();
  });

  it('is GITHUB_023 when it can open none of the tokens for the repository, writing nothing', async () => {
    const { resolver, store } = build({
      tokens: [record('t1', [repository(7, 'acme/a')]), record('t2', [repository(7, 'acme/a')])],
      unopenable: ['t1', 't2'],
    });

    await expect(resolver.credentialFor(testId('ana'), 7, NOW)).rejects.toMatchObject({
      code: 'GITHUB_023',
    });
    expect(store.recordRefusal).not.toHaveBeenCalled();
  });

  it('is GITHUB_023 when the only token that opened the repository was refused', async () => {
    const { resolver } = build({
      tokens: [{ ...record('t1', [repository(7, 'acme/a')]), refusedAt: NOW }],
    });

    await expect(resolver.credentialFor(testId('ana'), 7, NOW)).rejects.toMatchObject({
      code: 'GITHUB_023',
    });
  });
});
