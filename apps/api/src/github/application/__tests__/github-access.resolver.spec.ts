import { emptyScope } from '@oppenheimer/backend-authz';
import { Some } from 'oxide.ts';
import { memoryCacheFake } from '../../../__tests__/cache-fake.spec-support';
import {
  githubTokenResolverFake,
  githubUserGrantResolverFake,
} from '../../__tests__/github-collaborators.spec-support';
import {
  githubAppFake,
  githubInstallationRepositoryFake,
} from '../../__tests__/github-ports.spec-support';
import { GithubInstallationEntity } from '../../domain/github-installation.entity';
import { GithubAccessResolver } from '../credentials/github-access.resolver';

/**
 * How long an installation's token is reused: until five minutes before the
 * instant GitHub said it expires, by the wall clock, since that is the clock
 * GitHub named the instant on.
 */
const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const HOUR = 60 * 60_000;
const MARGIN = 5 * 60_000;

/** Reads with an installation whose every mint is numbered and expires at `expiresAt`. */
function setup(expiresAt: Date) {
  const installation = GithubInstallationEntity.connect({
    organizationId: 'org-1',
    githubInstallationId: 45678901,
    accountLogin: 'acme-labs',
    accountType: 'Organization',
    repositorySelection: 'all',
    installedByUserId: 'ana',
    suspendedAt: null,
  });
  let minted = 0;
  const access = new GithubAccessResolver(
    githubInstallationRepositoryFake({ findOneById: async () => Some(installation) }),
    githubAppFake({
      mintInstallationToken: async () => ({ token: `ghs_${++minted}`, expiresAt }),
    }),
    githubUserGrantResolverFake(),
    memoryCacheFake(),
    githubTokenResolverFake(),
  );
  return async () => {
    const credential = await access.readCredential(emptyScope('ana', 'org-1'), {
      kind: 'installation',
      installationId: installation.id,
      githubRepoId: 1,
    });
    return credential.token;
  };
}

describe('GithubAccessResolver.readCredential', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // What breaks this: a margin off by a millisecond or read in the wrong unit,
  // so a read goes out on a token GitHub is about to refuse.
  it('reuses the token up to the last millisecond before the margin, and mints at the margin', async () => {
    const read = setup(new Date(NOW + HOUR));
    await expect(read()).resolves.toBe('ghs_1');

    vi.setSystemTime(NOW + HOUR - MARGIN - 1);
    await expect(read()).resolves.toBe('ghs_1');

    vi.setSystemTime(NOW + HOUR - MARGIN);
    await expect(read()).resolves.toBe('ghs_2');
  });

  it('mints again when the wall clock steps past the expiry', async () => {
    const read = setup(new Date(NOW + HOUR));
    await read();
    vi.setSystemTime(NOW + 24 * HOUR);
    await expect(read()).resolves.toBe('ghs_2');
  });

  // What breaks this: an expiry that is no date failing the read whose token GitHub did mint.
  it('uses a token whose expiry cannot be read, and never reuses it', async () => {
    const read = setup(new Date(Number.NaN));
    await expect(read()).resolves.toBe('ghs_1');
    await expect(read()).resolves.toBe('ghs_2');
  });
});
