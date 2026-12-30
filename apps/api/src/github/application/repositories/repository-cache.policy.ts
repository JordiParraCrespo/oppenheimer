import { type CacheKey, cacheKey } from '@oppenheimer/backend-cache';
import type { GithubListRead, GithubRepository } from '../../infrastructure/github-app.port';

/*
 * Where GitHub's answers about an installation's repositories are cached. The
 * pickers, the scoped reads and the pull requests' directory share the one
 * listing, so its key and lifetime are spelled here and nowhere else.
 */

/**
 * Long enough that typing in a picker, or a burst of session starts, costs
 * GitHub one call; short enough that a repository created or renamed a minute
 * ago is there while someone is still looking at the console.
 */
export const REPOSITORIES_TTL_SECONDS = 60;

/** The repositories an installation covers, as far as they are read, under our id for the installation. */
export function installationRepositoriesKey(
  installationId: string,
): CacheKey<GithubListRead<GithubRepository>> {
  return cacheKey('github:repository-list', installationId);
}

/** One repository as GitHub answered it, under the installation that may see it. */
export function repositoryKey(
  githubInstallationId: number,
  githubRepoId: number,
): CacheKey<GithubRepository> {
  return cacheKey('github:repository', githubInstallationId, githubRepoId);
}
