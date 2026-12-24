import { describe, expect, it } from 'vitest';
import { expectProjectError } from '../../__tests__/project-errors.spec-support';
import type { ProjectRepositoryProps } from '../../domain/project-repositories.policy';
import { ProjectErrors } from '../../domain/projects.errors';
import { ProjectInvalidRepositoriesError } from '../project-errors.factory';
import { assertHoldable } from '../project-settings.resolver';

/**
 * A repository list the aggregate would refuse is answered before GitHub is asked,
 * as `PROJECTS_006` with a detail naming what is wrong. Which lists are refused is
 * the policy's (`project-repositories.policy.ts`); this proves the problem each one
 * reaches a client as.
 */

const repo = (githubRepoId: string, isDefault: boolean, baseBranch = 'main') =>
  ({
    installationId: 'installation-1',
    githubRepoId,
    repositoryFullName: `acme/repo-${githubRepoId}`,
    baseBranch,
    isDefault,
  }) satisfies ProjectRepositoryProps;

function refusalOf(repositories: readonly ProjectRepositoryProps[]): unknown {
  try {
    assertHoldable(repositories);
  } catch (error) {
    return error;
  }
  throw new Error('expected the list to be refused');
}

describe('assertHoldable', () => {
  it('lets a holdable list, or an empty one, through', () => {
    expect(() => assertHoldable([])).not.toThrow();
    expect(() => assertHoldable([repo('1', true), repo('2', false)])).not.toThrow();
  });

  it.each([
    [
      'no default',
      [repo('1', false)],
      'At least one of the project’s repositories must be a default',
    ],
    ['a duplicate', [repo('1', true), repo('1', false)], 'A repository appears more than once'],
    [
      'too many',
      Array.from({ length: 21 }, (_, i) => repo(String(i), i === 0)),
      'A project holds at most 20 repositories',
    ],
    ['a blank base', [repo('1', true, '  ')], 'Every repository needs a base branch'],
  ])('refuses a list with %s as PROJECTS_006, naming it', (_case, repositories, detail) => {
    const error = refusalOf(repositories);

    expect(error).toMatchObject({ code: 'PROJECTS_006' });
    expectProjectError(error, ProjectInvalidRepositoriesError, ProjectErrors.INVALID_REPOSITORIES, {
      detail,
    });
  });
});
