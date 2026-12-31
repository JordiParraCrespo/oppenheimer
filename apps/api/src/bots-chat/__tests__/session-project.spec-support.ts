import type { HostId, ProjectId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { ProjectEntity, type ProjectProps } from '../../projects/domain/project.entity';

/** The project a bot's session is started in, and the hosts it may fall back to. */
/**
 * How `sessions_start` decides what to start, before anything is dispatched:
 * the host falls back from the one named to the project's default to the
 * home host, the repository to the project's default, and a missing or
 * wrong part comes back as the sentence the model needs. Then the words the
 * other session tools answer and put on a card: a decision waiting, its
 * answer, a stop, a close. The dispatch is the session tools' spec.
 */
export const HOME = testId<HostId>('11111111-1111-4111-8111-111111111111');
export const PROJECT_HOST = testId<HostId>('22222222-2222-4222-8222-222222222222');
export const PROJECT = testId<ProjectId>('33333333-3333-4333-8333-333333333333');
export const INSTALLATION = '44444444-4444-4444-8444-444444444444';

export function repository(
  overrides: Partial<ProjectProps['repositories'][number]> = {},
): ProjectProps['repositories'][number] {
  return {
    installationId: INSTALLATION,
    githubRepoId: '42',
    repositoryFullName: 'acme/app',
    baseBranch: 'main',
    isDefault: true,
    ...overrides,
  };
}

export const project = (overrides: Partial<ProjectProps> = {}) =>
  ProjectEntity.create({
    id: PROJECT,
    props: {
      organizationId: testId('org-1'),
      name: 'App',
      slug: 'app',
      archivedAt: null,
      createdByUserId: null,
      repositories: [repository()],
      defaultHostId: null,
      defaultAgent: null,
      isUnassigned: false,
      ...overrides,
    },
  });
