import type { CacheService } from '@oppenheimer/backend-cache';
import type {
  GithubUserGrantRecord,
  GithubUserGrantRepositoryPort,
} from '../../database/github-user-grant.repository.port';
import type { GithubAppPort } from '../../infrastructure/github-app.port';
import type { UserTokenSealerPort } from '../../infrastructure/user-token-sealer.port';
import { GithubUserGrantResolver } from '../github-user-grant.resolver';

/**
 * A person's GitHub grant when its token is about to lapse and more than one
 * request wants it. GitHub spends a refresh token on its first use, so the
 * grant survives only if a second refresh is never tried with a spent one, and
 * only GitHub's refusal, never Redis's silence, may drop it. That the lock
 * itself is safe is `cache-consistency.integration.spec.ts`'s.
 */
const HOUR = 60 * 60_000;

const sealer: UserTokenSealerPort = {
  isConfigured: () => true,
  seal: (plaintext) => Buffer.from(plaintext),
  open: (sealed) => sealed.toString(),
};

const grant = (access: string, refresh: string, expiresInMs: number): GithubUserGrantRecord => ({
  userId: 'ana',
  githubUserId: 1,
  login: 'ana-dev',
  accessTokenSealed: Buffer.from(access),
  accessExpiresAt: new Date(Date.now() + expiresInMs),
  refreshTokenSealed: Buffer.from(refresh),
  refreshExpiresAt: new Date(Date.now() + 1_000 * HOUR),
});

/** What each read of the grant answers in turn, the last one from then on. */
function setup(...reads: GithubUserGrantRecord[]) {
  const grants = {
    findByUserId: vi.fn(async () => (reads.length > 1 ? reads.shift() : reads[0]) ?? null),
    upsert: vi.fn(async () => {}),
    deleteByUserId: vi.fn(async () => {}),
  } satisfies Partial<GithubUserGrantRepositoryPort>;
  const github = {
    refreshUserToken: vi.fn(async () => ({
      accessToken: 'new-access',
      accessExpiresAt: new Date(Date.now() + 8 * HOUR),
      refreshToken: 'new-refresh',
      refreshExpiresAt: new Date(Date.now() + 1_000 * HOUR),
    })),
  } satisfies Partial<GithubAppPort>;
  const cache = {
    setIfAbsent: vi.fn(async (_key: string, _value: unknown, _ttlSeconds: number) => true),
    delIfEqual: vi.fn(async (_key: string, _value: unknown) => true),
  } satisfies Partial<Record<keyof CacheService, unknown>>;
  const resolver = new GithubUserGrantResolver(
    grants as unknown as GithubUserGrantRepositoryPort,
    sealer,
    github as unknown as GithubAppPort,
    cache as unknown as CacheService,
  );
  return { resolver, grants, github, cache };
}

describe('GithubUserGrantResolver.actorFor', () => {
  const lapsing = () => grant('old-access', 'old-refresh', 60_000);

  it('refreshes a lapsing token under the person’s lock, stores it and frees the lock', async () => {
    const { resolver, grants, github, cache } = setup(lapsing());

    await expect(resolver.actorFor('ana')).resolves.toMatchObject({ token: 'new-access' });

    expect(github.refreshUserToken).toHaveBeenCalledWith('old-refresh');
    expect(grants.upsert).toHaveBeenCalledTimes(1);
    const [lock, holder] = cache.setIfAbsent.mock.calls[0] ?? [];
    expect(lock).toBe('github:user-grant:refresh:ana');
    expect(cache.delIfEqual).toHaveBeenCalledWith(lock, holder);
  });

  it('refreshes at five minutes before the expiry, and not a millisecond sooner', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T12:00:00Z') });
    try {
      const fresh = setup(grant('access', 'refresh', 5 * 60_000 + 1));
      await expect(fresh.resolver.actorFor('ana')).resolves.toMatchObject({ token: 'access' });
      expect(fresh.cache.setIfAbsent).not.toHaveBeenCalled();

      const due = setup(grant('access', 'refresh', 5 * 60_000));
      await expect(due.resolver.actorFor('ana')).resolves.toMatchObject({ token: 'new-access' });
      // Thirty seconds, not milliseconds: it must outlast the call to GitHub.
      expect(due.cache.setIfAbsent.mock.calls[0]?.[2]).toBe(30);
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses what another request stored between its read and its lock, and spends no token', async () => {
    const { resolver, grants, github, cache } = setup(
      lapsing(),
      grant('their-access', 'their-refresh', 8 * HOUR),
    );

    await expect(resolver.actorFor('ana')).resolves.toMatchObject({ token: 'their-access' });

    expect(github.refreshUserToken).not.toHaveBeenCalled();
    expect(grants.deleteByUserId).not.toHaveBeenCalled();
    expect(cache.delIfEqual).toHaveBeenCalledTimes(1);
  });

  it('keeps the grant, and refreshes nothing, when Redis cannot give the lock', async () => {
    const { resolver, grants, github, cache } = setup(lapsing());
    cache.setIfAbsent.mockRejectedValue(new Error("Stream isn't writeable"));

    await expect(resolver.actorFor('ana')).resolves.toBeNull();

    expect(github.refreshUserToken).not.toHaveBeenCalled();
    expect(grants.deleteByUserId).not.toHaveBeenCalled();
  });

  it('keeps a refreshed grant when its lock cannot be freed', async () => {
    const { resolver, grants, cache } = setup(lapsing());
    cache.delIfEqual.mockRejectedValue(new Error('Command timed out'));

    await expect(resolver.actorFor('ana')).resolves.toMatchObject({ token: 'new-access' });

    expect(grants.deleteByUserId).not.toHaveBeenCalled();
  });

  it('drops a grant GitHub refuses to refresh, and frees the lock', async () => {
    const { resolver, grants, github, cache } = setup(lapsing());
    github.refreshUserToken.mockRejectedValue(new Error('bad_refresh_token'));

    await expect(resolver.actorFor('ana')).resolves.toBeNull();

    expect(grants.deleteByUserId).toHaveBeenCalledWith('ana');
    expect(cache.delIfEqual).toHaveBeenCalledTimes(1);
  });
});
