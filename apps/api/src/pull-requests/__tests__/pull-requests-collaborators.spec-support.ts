import { vi } from 'vitest';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { pullRequestDirectoryFake } from '../../github/__tests__/github-ports.spec-support';
import { WatchedRepositoriesResolver } from '../application/watched-repositories.resolver';
import { watchedRepositoryRepositoryFake } from './pull-requests-ports.spec-support';

/**
 * The pull-requests module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function watchedRepositoriesResolverFake(
  answers: Partial<WatchedRepositoriesResolver> = {},
) {
  const fake = fakeOf<WatchedRepositoriesResolver>('WatchedRepositoriesResolver');
  return fake.track(
    Object.assign(
      new WatchedRepositoriesResolver(
        pullRequestDirectoryFake(),
        watchedRepositoryRepositoryFake(),
      ),
      {
        all: vi.fn(answers.all ?? fake.unexpected('all')),
        watched: vi.fn(answers.watched ?? fake.unexpected('watched')),
        anyWatched: vi.fn(answers.anyWatched ?? fake.unexpected('anyWatched')),
      },
    ),
  );
}
