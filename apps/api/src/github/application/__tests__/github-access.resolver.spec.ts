import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { memoryCacheFake } from '../../../__tests__/cache-fake.spec-support';
import { testId } from '../../../__tests__/ids.spec-support';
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
const NOW = Time.fromDate(new Date('2026-12-23T12:00:00.000Z'));
const IN_AN_HOUR = NOW.add(Duration.hours(1));
const MARGIN = Duration.minutes(5);

/** Reads with an installation whose every mint is numbered and expires at `expiresAt`. */
function setup(expiresAt: Date) {
  const installation = GithubInstallationEntity.connect(
    {
      organizationId: testId('org-1'),
      githubInstallationId: 45678901,
      accountLogin: 'acme-labs',
      accountType: 'Organization',
      repositorySelection: 'all',
      installedByUserId: testId('ana'),
      suspendedAt: null,
    },
    NOW.toDate(),
  );
  const clock = new FakeClock(NOW);
  let minted = 0;
  const access = new GithubAccessResolver(
    githubInstallationRepositoryFake({ findOneById: async () => Some(installation) }),
    githubAppFake({
      mintInstallationToken: async () => ({ token: `ghs_${++minted}`, expiresAt }),
    }),
    githubUserGrantResolverFake(),
    memoryCacheFake(),
    githubTokenResolverFake(),
    clock,
  );
  const read = async () => {
    const credential = await access.readCredential(emptyScope(testId('ana'), testId('org-1')), {
      kind: 'installation',
      installationId: installation.id,
      githubRepoId: 1,
    });
    return credential.token;
  };
  return { read, clock };
}

describe('GithubAccessResolver.readCredential', () => {
  // What breaks this: a margin off by a millisecond or read in the wrong unit,
  // so a read goes out on a token GitHub is about to refuse.
  it('reuses the token up to the last millisecond before the margin, and mints at the margin', async () => {
    const { read, clock } = setup(IN_AN_HOUR.toDate());
    await expect(read()).resolves.toBe('ghs_1');

    clock.set(IN_AN_HOUR.subtract(MARGIN).subtract(Duration.milliseconds(1)));
    await expect(read()).resolves.toBe('ghs_1');

    clock.set(IN_AN_HOUR.subtract(MARGIN));
    await expect(read()).resolves.toBe('ghs_2');
  });

  it('mints again when the wall clock steps past the expiry', async () => {
    const { read, clock } = setup(IN_AN_HOUR.toDate());
    await read();
    clock.set(NOW.add(Duration.hours(24)));
    await expect(read()).resolves.toBe('ghs_2');
  });

  // What breaks this: an expiry that is no date failing the read whose token GitHub did mint.
  it('uses a token whose expiry cannot be read, and never reuses it', async () => {
    const { read } = setup(new Date(Number.NaN));
    await expect(read()).resolves.toBe('ghs_1');
    await expect(read()).resolves.toBe('ghs_2');
  });
});
