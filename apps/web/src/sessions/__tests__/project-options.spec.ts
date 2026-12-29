import { ProjectEntity } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { toProjectOptions } from '../lib/session-options';

const repo = (githubRepoId: string, fullName: string, isDefault: boolean, baseBranch: string) => ({
  id: `row-${githubRepoId}`,
  installationId: 'inst-1',
  githubRepoId,
  fullName,
  isDefault,
  baseBranch,
});

function project(
  overrides: {
    defaultHostId?: string | null;
    defaultAgent?: 'codex' | null;
    repositories?: ReturnType<typeof repo>[];
  } = {},
) {
  return new ProjectEntity(
    'p-1',
    'XRP Mobile',
    'xrp-mobile',
    false,
    'defaultHostId' in overrides ? (overrides.defaultHostId ?? null) : 'host-1',
    'defaultAgent' in overrides ? (overrides.defaultAgent ?? null) : 'codex',
    overrides.repositories ?? [
      repo('1', 'acme/atlas', false, 'main'),
      repo('2', 'acme/xrp-mobile', true, 'develop'),
    ],
    new Date(),
    new Date(),
  );
}

describe('toProjectOptions', () => {
  it('names the project and, under it, what every new session clones', () => {
    expect(
      toProjectOptions([project()], { noRepositories: 'none', unassigned: 'Unassigned' }),
    ).toEqual([
      expect.objectContaining({ value: 'p-1', label: 'XRP Mobile', description: 'xrp-mobile' }),
    ]);
    const bare = new ProjectEntity(
      'p',
      'Notes',
      'notes',
      false,
      null,
      null,
      [],
      new Date(),
      new Date(),
    );
    expect(
      toProjectOptions([bare], { noRepositories: 'none', unassigned: 'Unassigned' })[0]
        ?.description,
    ).toBe('none');
  });
});
