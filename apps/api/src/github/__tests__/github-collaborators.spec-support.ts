import { vi } from 'vitest';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { GithubAccessResolver } from '../application/credentials/github-access.resolver';
import { GithubTokenResolver } from '../application/credentials/github-token.resolver';
import { GithubUserGrantResolver } from '../application/credentials/github-user-grant.resolver';
import { InstallStateResolver } from '../application/installations/install-state.resolver';
import { PullRequestSnapshotResolver } from '../application/pull-requests/pull-request-snapshot.resolver';
import { GithubTokenMapper } from '../github-token.mapper';
import {
  githubAppFake,
  githubInstallationRepositoryFake,
  githubPullsFake,
  githubTokenRepositoryFake,
  githubTokensFake,
  githubUserGrantRepositoryFake,
  userTokenSealerFake,
} from './github-ports.spec-support';

/**
 * The github module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function githubUserGrantResolverFake(answers: Partial<GithubUserGrantResolver> = {}) {
  const fake = fakeOf<GithubUserGrantResolver>('GithubUserGrantResolver');
  return fake.track(
    Object.assign(
      new GithubUserGrantResolver(
        githubUserGrantRepositoryFake(),
        userTokenSealerFake(),
        githubAppFake(),
        memoryCacheFake(),
      ),
      {
        keep: vi.fn(answers.keep ?? fake.unexpected('keep')),
        loginOf: vi.fn(answers.loginOf ?? fake.unexpected('loginOf')),
        actorFor: vi.fn(answers.actorFor ?? fake.unexpected('actorFor')),
      },
    ),
  );
}

export function githubTokenMapperFake(answers: Partial<GithubTokenMapper> = {}) {
  const fake = fakeOf<GithubTokenMapper>('GithubTokenMapper');
  return fake.track(
    Object.assign(new GithubTokenMapper(), {
      toResponse: vi.fn(answers.toResponse ?? fake.unexpected('toResponse')),
      toCheck: vi.fn(answers.toCheck ?? fake.unexpected('toCheck')),
      toReads: vi.fn(answers.toReads ?? fake.unexpected('toReads')),
      toUserIds: vi.fn(answers.toUserIds ?? fake.unexpected('toUserIds')),
      toPageResponse: vi.fn(answers.toPageResponse ?? fake.unexpected('toPageResponse')),
      toReadsPage: vi.fn(answers.toReadsPage ?? fake.unexpected('toReadsPage')),
    }),
  );
}

export function githubTokenResolverFake(answers: Partial<GithubTokenResolver> = {}) {
  const fake = fakeOf<GithubTokenResolver>('GithubTokenResolver');
  return fake.track(
    Object.assign(
      new GithubTokenResolver(
        githubTokenRepositoryFake(),
        githubTokensFake(),
        userTokenSealerFake(),
        githubTokenMapperFake(),
      ),
      {
        isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
        findOwn: vi.fn(answers.findOwn ?? fake.unexpected('findOwn')),
        add: vi.fn(answers.add ?? fake.unexpected('add')),
        recheck: vi.fn(answers.recheck ?? fake.unexpected('recheck')),
        relabel: vi.fn(answers.relabel ?? fake.unexpected('relabel')),
        remove: vi.fn(answers.remove ?? fake.unexpected('remove')),
        pin: vi.fn(answers.pin ?? fake.unexpected('pin')),
        unpin: vi.fn(answers.unpin ?? fake.unexpected('unpin')),
        repositoriesOf: vi.fn(answers.repositoriesOf ?? fake.unexpected('repositoriesOf')),
        repositoryOf: vi.fn(answers.repositoryOf ?? fake.unexpected('repositoryOf')),
        credentialFor: vi.fn(answers.credentialFor ?? fake.unexpected('credentialFor')),
        isUsable: vi.fn(answers.isUsable ?? fake.unexpected('isUsable')),
        requireOwn: vi.fn(answers.requireOwn ?? fake.unexpected('requireOwn')),
        findOwnPage: vi.fn(answers.findOwnPage ?? fake.unexpected('findOwnPage')),
      },
    ),
  );
}

export function githubAccessResolverFake(answers: Partial<GithubAccessResolver> = {}) {
  const fake = fakeOf<GithubAccessResolver>('GithubAccessResolver');
  return fake.track(
    Object.assign(
      new GithubAccessResolver(
        githubInstallationRepositoryFake(),
        githubAppFake(),
        githubUserGrantResolverFake(),
        memoryCacheFake(),
        githubTokenResolverFake(),
      ),
      {
        repositoryOf: vi.fn(answers.repositoryOf ?? fake.unexpected('repositoryOf')),
        readCredential: vi.fn(answers.readCredential ?? fake.unexpected('readCredential')),
        writeCredential: vi.fn(answers.writeCredential ?? fake.unexpected('writeCredential')),
        appCredential: vi.fn(answers.appCredential ?? fake.unexpected('appCredential')),
        tokenRepositories: vi.fn(answers.tokenRepositories ?? fake.unexpected('tokenRepositories')),
        tokenLogin: vi.fn(answers.tokenLogin ?? fake.unexpected('tokenLogin')),
        unlistedRepository: vi.fn(
          answers.unlistedRepository ?? fake.unexpected('unlistedRepository'),
        ),
        usableInstallation: vi.fn(
          answers.usableInstallation ?? fake.unexpected('usableInstallation'),
        ),
      },
    ),
  );
}

export function installStateResolverFake(answers: Partial<InstallStateResolver> = {}) {
  const fake = fakeOf<InstallStateResolver>('InstallStateResolver');
  return fake.track(
    Object.assign(new InstallStateResolver(memoryCacheFake()), {
      mint: vi.fn(answers.mint ?? fake.unexpected('mint')),
      redeem: vi.fn(answers.redeem ?? fake.unexpected('redeem')),
    }),
  );
}

export function pullRequestSnapshotResolverFake(
  answers: Partial<PullRequestSnapshotResolver> = {},
) {
  const fake = fakeOf<PullRequestSnapshotResolver>('PullRequestSnapshotResolver');
  return fake.track(
    Object.assign(new PullRequestSnapshotResolver(githubPullsFake(), memoryCacheFake()), {
      fill: vi.fn(answers.fill ?? fake.unexpected('fill')),
      fillClosed: vi.fn(answers.fillClosed ?? fake.unexpected('fillClosed')),
      kept: answers.kept ?? fake.unexpected('kept'),
      keep: answers.keep ?? fake.unexpected('keep'),
    }),
  );
}
