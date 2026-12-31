import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { testId } from '../../__tests__/ids.spec-support';
import { GithubAccessResolver } from '../application/credentials/github-access.resolver';
import { GithubTokenResolver } from '../application/credentials/github-token.resolver';
import { DisconnectInstallationCommand } from '../commands/disconnect-installation/disconnect-installation.command';
import { DisconnectInstallationCommandHandler } from '../commands/disconnect-installation/disconnect-installation.command-handler';
import type { GithubTokenRecord } from '../database/github-token.repository.port';
import { GithubInstallationEntity } from '../domain/github-installation.entity';
import { GithubTokenResponseMapper } from '../dtos/github-token-response.mapper';
import { FindGithubTokenQuery } from '../queries/find-github-token/find-github-token.query';
import { FindGithubTokenQueryHandler } from '../queries/find-github-token/find-github-token.query-handler';
import { FindGithubTokenReadsQuery } from '../queries/find-github-token-reads/find-github-token-reads.query';
import { FindGithubTokenReadsQueryHandler } from '../queries/find-github-token-reads/find-github-token-reads.query-handler';
import { FindGithubTokenReadsPageQuery } from '../queries/find-github-token-reads-page/find-github-token-reads-page.query';
import { FindGithubTokenReadsPageQueryHandler } from '../queries/find-github-token-reads-page/find-github-token-reads-page.query-handler';
import { FindGithubTokensPageQuery } from '../queries/find-github-tokens-page/find-github-tokens-page.query';
import { FindGithubTokensPageQueryHandler } from '../queries/find-github-tokens-page/find-github-tokens-page.query-handler';
import { githubUserGrantResolverFake } from './github-collaborators.spec-support';
import {
  githubAppFake,
  githubInstallationRepositoryFake,
  githubTokenRepositoryFake,
  githubTokensFake,
  userTokenSealerFake,
} from './github-ports.spec-support';

/**
 * Whether a person's token still works, and when an installation was given up,
 * by the instant the handler read. The token here lapsed long before these
 * specs run and a minute after `NOW`. What breaks this: a read or a write that
 * takes the time from anywhere but the injected clock, or hands none on.
 */
const NOW = new Date('2026-10-26T12:00:00.000Z');
const A_MINUTE_LATER = new Date('2026-10-26T12:01:00.000Z');
const TOKEN: GithubTokenRecord = {
  id: 'token-1',
  userId: testId('ana'),
  label: 'billing',
  kind: 'fine_grained',
  githubUserId: 583231,
  login: 'ana-dev',
  tokenSealed: Buffer.from('sealed'),
  scopes: null,
  expiresAt: A_MINUTE_LATER,
  repositories: [
    {
      githubRepoId: 7,
      name: 'billing',
      fullName: 'acme-labs/billing',
      defaultBranch: 'main',
      private: true,
      archived: false,
    },
  ],
  stoppedShort: false,
  checkedAt: new Date('2026-10-01T00:00:00.000Z'),
  refusedAt: null,
  createdAt: new Date('2026-10-01T00:00:00.000Z'),
};
const scope = emptyScope(testId('ana'), testId('org-1'));

function setup(at: Date) {
  const clock = new FakeClock(Time.fromDate(at));
  const tokens = new GithubTokenResolver(
    githubTokenRepositoryFake({
      findOwn: async () => [TOKEN],
      findOwnPage: async () => ({ items: [TOKEN], total: 1, next: null }),
      findOneOwn: async () => Some(TOKEN),
      findPins: async () => [],
    }),
    githubTokensFake(),
    userTokenSealerFake({ isConfigured: () => true, open: () => 'github_pat_secret' }),
    clock,
  );
  const access = new GithubAccessResolver(
    githubInstallationRepositoryFake(),
    githubAppFake(),
    githubUserGrantResolverFake(),
    memoryCacheFake(),
    tokens,
    clock,
  );
  return { clock, tokens, access };
}

describe('a token of the person’s own that is about to lapse', () => {
  it.each([
    ['reads until then', NOW, TOKEN.id],
    ['reads nothing from then on', A_MINUTE_LATER, null],
  ])('%s, in every list', async (_what, at, tokenId) => {
    const { clock, tokens } = setup(at);
    const reads = await new FindGithubTokenReadsQueryHandler(
      tokens,
      new GithubTokenResponseMapper(),
      clock,
    ).execute(new FindGithubTokenReadsQuery({ userId: testId('ana') }));
    expect(reads.map((read) => read.tokenId)).toEqual([tokenId]);

    const page = await new FindGithubTokenReadsPageQueryHandler(tokens, clock).execute(
      new FindGithubTokenReadsPageQuery({ userId: testId('ana') }),
    );
    expect(page.items.map((read) => read.tokenId)).toEqual([tokenId]);

    const one = await new FindGithubTokenQueryHandler(
      tokens,
      new GithubTokenResponseMapper(),
      clock,
    ).execute(new FindGithubTokenQuery({ userId: testId('ana'), tokenId: TOKEN.id }));
    expect(one.usable).toBe(tokenId !== null);

    const own = await new FindGithubTokensPageQueryHandler(tokens, clock).execute(
      new FindGithubTokensPageQuery({ userId: testId('ana'), page: { limit: 20 } }),
    );
    expect(own.items.map((token) => token.usable)).toEqual([tokenId !== null]);
  });

  it('is a credential until then, and refused from then on', async () => {
    const address = { kind: 'tokens' as const, githubRepoId: 7 };
    const { access } = setup(NOW);
    await expect(access.repositoryOf(scope, address)).resolves.toMatchObject({ githubRepoId: 7 });
    await expect(access.tokenRepositories(scope)).resolves.toHaveLength(1);
    await expect(access.readCredential(scope, address)).resolves.toMatchObject({
      token: 'github_pat_secret',
    });
    await expect(setup(A_MINUTE_LATER).access.readCredential(scope, address)).rejects.toMatchObject(
      { code: 'GITHUB_023' },
    );
  });
});

describe('disconnecting an installation', () => {
  it('dates it, and its row, by the instant it was given up', async () => {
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
      new Date('2026-09-01T00:00:00.000Z'),
    );
    const installations = githubInstallationRepositoryFake({
      findOneById: async () => Some(installation),
      saveDisconnect: async () => undefined,
    });
    await new DisconnectInstallationCommandHandler(
      installations,
      new FakeClock(Time.fromDate(NOW)),
    ).execute(new DisconnectInstallationCommand({ scope, installationId: installation.id }));

    expect(installations.saveDisconnect).toHaveBeenCalledWith(installation);
    expect(installation).toMatchObject({ deletedAt: NOW, updatedAt: NOW });
  });
});
