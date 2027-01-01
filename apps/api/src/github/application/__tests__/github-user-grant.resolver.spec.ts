import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { Option, Some } from 'oxide.ts';
import { memoryCacheFake } from '../../../__tests__/cache-fake.spec-support';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  githubAppFake,
  githubUserGrantRepositoryFake,
} from '../../__tests__/github-ports.spec-support';
import type { GithubUserGrantRecord } from '../../database/github-user-grant.repository.port';
import { GithubErrors } from '../../domain/github.errors';
import type { UserTokenSealerPort } from '../../infrastructure/user-token-sealer.port';
import { GithubUserGrantResolver } from '../credentials/github-user-grant.resolver';

/**
 * A person's GitHub grant when its token is about to lapse and more than one
 * request wants it. GitHub spends a refresh token on its first use, so the
 * grant survives only if a second refresh is never tried with a spent one, and
 * only GitHub's refusal, never Redis's silence, may drop it. That the lock
 * itself is safe is `cache-consistency.integration.spec.ts`'s.
 */
const HOUR = Duration.hours(1).toMilliseconds();
const NOW = Time.fromDate(new Date('2026-12-22T12:00:00Z'));
const inMs = (ms: number) => NOW.add(Duration.milliseconds(ms)).toDate();

const sealer: UserTokenSealerPort = {
  isConfigured: () => true,
  seal: (plaintext) => Buffer.from(plaintext),
  open: (sealed) => {
    const opened = sealed.toString();
    if (opened === 'unreadable')
      throw new Error('Unsupported state or unable to authenticate data');
    return opened;
  },
};

const grant = (access: string, refresh: string, expiresInMs: number): GithubUserGrantRecord => ({
  userId: testId('ana'),
  githubUserId: 1,
  login: 'ana-dev',
  accessTokenSealed: Buffer.from(access),
  accessExpiresAt: inMs(expiresInMs),
  refreshTokenSealed: Buffer.from(refresh),
  refreshExpiresAt: inMs(1_000 * HOUR),
});

/** What each read of the grant answers in turn, the last one from then on. */
function setup(...reads: GithubUserGrantRecord[]) {
  const grants = githubUserGrantRepositoryFake({
    findByUserId: vi.fn(async () => Option(reads.length > 1 ? reads.shift() : reads[0])),
    replace: vi.fn(async () => true),
    drop: vi.fn(async () => {}),
  });
  const github = githubAppFake({
    refreshUserToken: vi.fn(async () => ({
      accessToken: 'new-access',
      accessExpiresAt: inMs(8 * HOUR),
      refreshToken: 'new-refresh',
      refreshExpiresAt: inMs(1_000 * HOUR),
    })),
  });
  const cache = memoryCacheFake();
  const clock = new FakeClock(NOW);
  const resolver = new GithubUserGrantResolver(grants, sealer, github, cache, clock);
  return { resolver, grants, github, cache, clock };
}

describe('GithubUserGrantResolver.loginOf', () => {
  it('is the connected account’s login, and null for a person who connected none', async () => {
    const stored = grant('access', 'refresh', HOUR);
    await expect(setup(stored).resolver.loginOf(testId('ana'))).resolves.toBe(stored.login);
    await expect(setup().resolver.loginOf(testId('ana'))).resolves.toBeNull();
  });
});

describe('GithubUserGrantResolver.actorFor', () => {
  it('is nobody for a person who connected no account, and asks GitHub nothing', async () => {
    const { resolver, github, cache } = setup();
    await expect(resolver.actorFor(testId('ana'))).resolves.toBeNull();
    expect(cache.setIfAbsent).not.toHaveBeenCalled();
    expect(github.refreshUserToken).not.toHaveBeenCalled();
  });

  const lapsing = () => grant('old-access', 'old-refresh', 60_000);

  it('refreshes a lapsing token under the person’s lock, stores it and frees the lock', async () => {
    const { resolver, grants, github, cache } = setup(lapsing());

    await expect(resolver.actorFor(testId('ana'))).resolves.toMatchObject({ token: 'new-access' });

    expect(github.refreshUserToken).toHaveBeenCalledWith('old-refresh');
    expect(grants.replace).toHaveBeenCalledTimes(1);
    const [lock, holder] = cache.setIfAbsent.mock.calls[0] ?? [];
    expect(lock).toBe('github:user-grant:refresh:ana');
    expect(cache.delIfEqual).toHaveBeenCalledWith(lock, holder);
  });

  it('refreshes at five minutes before the expiry, and not a millisecond sooner', async () => {
    const fresh = setup(grant('access', 'refresh', Duration.minutes(5).toMilliseconds() + 1));
    await expect(fresh.resolver.actorFor(testId('ana'))).resolves.toMatchObject({
      token: 'access',
    });
    expect(fresh.cache.setIfAbsent).not.toHaveBeenCalled();

    const due = setup(grant('access', 'refresh', Duration.minutes(5).toMilliseconds()));
    await expect(due.resolver.actorFor(testId('ana'))).resolves.toMatchObject({
      token: 'new-access',
    });
    // Thirty seconds, not milliseconds: it must outlast the call to GitHub.
    expect(due.cache.setIfAbsent.mock.calls).toEqual([
      ['github:user-grant:refresh:ana', expect.any(String), 30],
    ]);
  });

  it('uses what another request stored between its read and its lock, and spends no token', async () => {
    const { resolver, grants, github, cache } = setup(
      lapsing(),
      grant('their-access', 'their-refresh', 8 * HOUR),
    );

    await expect(resolver.actorFor(testId('ana'))).resolves.toMatchObject({
      token: 'their-access',
    });

    expect(github.refreshUserToken).not.toHaveBeenCalled();
    expect(grants.drop).not.toHaveBeenCalled();
    expect(cache.delIfEqual).toHaveBeenCalledTimes(1);
  });

  // What breaks this: the clock of the first read deciding on a grant that lapsed while it waited.
  it('waits for the request that holds the refresh, and judges what it stored at that time', async () => {
    const { resolver, grants, github, cache, clock } = setup(
      lapsing(),
      grant('their-access', 'their-refresh', Duration.minutes(6).toMilliseconds()),
    );
    cache.setIfAbsent.mockImplementation(async () => {
      clock.advance(Duration.minutes(2));
      return false;
    });

    await expect(resolver.actorFor(testId('ana'))).rejects.toMatchObject({
      code: GithubErrors.UPSTREAM_FAILED.code,
      extensions: { sent: false },
    });

    expect(github.refreshUserToken).not.toHaveBeenCalled();
    expect(grants.drop).not.toHaveBeenCalled();
  });

  it('uses what the request it waited for stored', async () => {
    const { resolver, github, cache } = setup(
      lapsing(),
      grant('their-access', 'their-refresh', 8 * HOUR),
    );
    cache.setIfAbsent.mockResolvedValue(false);

    await expect(resolver.actorFor(testId('ana'))).resolves.toMatchObject({
      token: 'their-access',
    });
    expect(github.refreshUserToken).not.toHaveBeenCalled();
  });

  it.each([
    ['while it waited for the refresh', false],
    ['before it took the lock', true],
  ])('is nobody when the person disconnected %s', async (_when, locked) => {
    const { resolver, grants, github, cache } = setup();
    grants.findByUserId.mockResolvedValueOnce(Some(lapsing()));
    if (!locked) cache.setIfAbsent.mockResolvedValue(false);

    await expect(resolver.actorFor(testId('ana'))).resolves.toBeNull();
    expect(github.refreshUserToken).not.toHaveBeenCalled();
  });

  it('keeps the grant, and refreshes nothing, when Redis cannot give the lock', async () => {
    const { resolver, grants, github, cache } = setup(lapsing());
    cache.setIfAbsent.mockRejectedValue(new Error("Stream isn't writeable"));

    await expect(resolver.actorFor(testId('ana'))).rejects.toMatchObject({
      code: GithubErrors.UPSTREAM_FAILED.code,
      extensions: { sent: false },
    });

    expect(github.refreshUserToken).not.toHaveBeenCalled();
    expect(grants.drop).not.toHaveBeenCalled();
  });

  it('keeps a refreshed grant when its lock cannot be freed', async () => {
    const { resolver, grants, cache } = setup(lapsing());
    cache.delIfEqual.mockRejectedValue(new Error('Command timed out'));

    await expect(resolver.actorFor(testId('ana'))).resolves.toMatchObject({ token: 'new-access' });

    expect(grants.drop).not.toHaveBeenCalled();
  });

  it('drops a grant whose refresh token has lapsed too, without taking the lock', async () => {
    const lapsed = { ...lapsing(), refreshExpiresAt: NOW.toDate() };
    const { resolver, grants, github, cache } = setup(lapsed);

    await expect(resolver.actorFor(testId('ana'))).resolves.toBeNull();

    expect(cache.setIfAbsent).not.toHaveBeenCalled();
    expect(github.refreshUserToken).not.toHaveBeenCalled();
    expect(grants.drop).toHaveBeenCalledWith(lapsed);
  });

  it('drops a grant GitHub refuses to refresh, and frees the lock', async () => {
    const { resolver, grants, github, cache } = setup(lapsing());
    github.refreshUserToken.mockRejectedValue(
      new AppError(GithubErrors.AUTHORIZATION_CODE_REJECTED, {
        extensions: { upstreamError: 'bad_refresh_token' },
      }),
    );

    await expect(resolver.actorFor(testId('ana'))).resolves.toBeNull();

    expect(grants.drop).toHaveBeenCalledWith(expect.objectContaining({ userId: 'ana' }));
    expect(cache.delIfEqual).toHaveBeenCalledTimes(1);
  });

  it('acts with a token that still holds when its refresh token has lapsed', async () => {
    const stored = { ...grant('access', 'spent', 8 * HOUR), refreshExpiresAt: NOW.toDate() };
    const { resolver, grants } = setup(stored);

    await expect(resolver.actorFor(testId('ana'))).resolves.toMatchObject({ token: 'access' });
    expect(grants.drop).not.toHaveBeenCalled();
  });

  // What breaks it: a grant dropped for any failure, so one slow answer of GitHub's
  // has the person connect again before they can review or merge.
  it.each([GithubErrors.UPSTREAM_FAILED, GithubErrors.RATE_LIMITED])(
    'keeps the grant and answers $code when GitHub could not answer',
    async (failure) => {
      const { resolver, grants, github, cache } = setup(lapsing());
      github.refreshUserToken.mockRejectedValueOnce(new AppError(failure));

      await expect(resolver.actorFor(testId('ana'))).rejects.toMatchObject({
        code: failure.code,
        // Only GitHub away leaves a bot wondering whether its comment went.
        extensions: failure === GithubErrors.UPSTREAM_FAILED ? { sent: false } : {},
      });

      expect(grants.drop).not.toHaveBeenCalled();
      expect(grants.replace).not.toHaveBeenCalled();
      expect(cache.delIfEqual).toHaveBeenCalledTimes(1);
      await expect(resolver.actorFor(testId('ana'))).resolves.toMatchObject({
        token: 'new-access',
      });
    },
  );

  it.each([
    ['access', grant('unreadable', 'refresh', 8 * HOUR)],
    ['refresh', grant('access', 'unreadable', 0)],
  ])(
    'drops a grant whose %s token cannot be opened, and asks GitHub nothing',
    async (_, stored) => {
      const { resolver, grants, github } = setup(stored);

      await expect(resolver.actorFor(testId('ana'))).resolves.toBeNull();

      expect(github.refreshUserToken).not.toHaveBeenCalled();
      expect(grants.drop).toHaveBeenCalledWith(stored);
    },
  );
});
