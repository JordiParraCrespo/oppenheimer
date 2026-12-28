import { repositoryKey } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import {
  projectBlock,
  projectChangesOf,
  projectInputOf,
} from '../dialogs/project/project-editor/lib/project-draft';

const row = (id: string, isDefault: boolean) => ({ id, isDefault, branch: 'main' });

describe('projectBlock', () => {
  it('asks for a name first, then a default among the repositories it holds', () => {
    expect(projectBlock('  ', [])).toBe('name');
    expect(projectBlock('XRP', [row('a', false)])).toBe('default');
  });

  it('saves a named project that holds no repository', () => {
    expect(projectBlock('Taxes', [])).toBeNull();
  });

  it('is ready once a named project holds a default repository', () => {
    expect(projectBlock('XRP', [row('a', true), row('b', false)])).toBeNull();
  });
});

/** What the project dialog sends. */
describe('projectInputOf', () => {
  const id = repositoryKey({ installationId: 'inst-1', githubRepoId: 2 });
  const values = (rows: { id: string; isDefault: boolean; branch: string }[]) => ({
    name: ' XRP ',
    rows,
    defaultHostId: null,
    defaultAgent: null,
  });

  it('sends the trimmed name and every row with its base', () => {
    expect(projectInputOf(values([{ id, isDefault: false, branch: 'develop' }]))).toEqual({
      name: 'XRP',
      repositories: [
        { installationId: 'inst-1', githubRepoId: 2, isDefault: false, baseBranch: 'develop' },
      ],
      defaultHostId: null,
      defaultAgent: null,
    });
  });

  it('drops a row whose id names nothing this screen knows', () => {
    expect(
      projectInputOf(values([{ id: 'garbage', isDefault: true, branch: 'main' }])).repositories,
    ).toEqual([]);
  });

  it('sends no name for Unassigned, and an emptied list as empty', () => {
    expect(projectInputOf(values([]), { fixed: true })).toEqual({
      repositories: [],
      defaultHostId: null,
      defaultAgent: null,
    });
  });
});

/** What Save sends for a project that exists. */
describe('projectChangesOf', () => {
  const id = repositoryKey({ installationId: 'inst-1', githubRepoId: 2 });
  const opened = {
    name: 'XRP',
    rows: [{ id, isDefault: true, branch: 'main' }],
    defaultHostId: 'host-1',
    defaultAgent: 'codex' as const,
  };

  it('sends the one setting the person changed, and none they left alone', () => {
    expect(projectChangesOf(opened, { ...opened, name: 'XRP Mobile' })).toEqual({
      name: 'XRP Mobile',
    });
    expect(projectChangesOf(opened, { ...opened, defaultHostId: null })).toEqual({
      defaultHostId: null,
    });
    expect(projectChangesOf(opened, { ...opened, defaultAgent: 'claude-code' })).toEqual({
      defaultAgent: 'claude-code',
    });
  });

  it('sends the whole list when a row, its base or its default changed, and an emptied one as empty', () => {
    expect(
      projectChangesOf(opened, { ...opened, rows: [{ id, isDefault: true, branch: 'develop' }] }),
    ).toEqual({
      repositories: [
        { installationId: 'inst-1', githubRepoId: 2, isDefault: true, baseBranch: 'develop' },
      ],
    });
    expect(projectChangesOf(opened, { ...opened, rows: [] })).toEqual({ repositories: [] });
  });

  it('sends nothing when only the space around the name changed', () => {
    expect(projectChangesOf(opened, { ...opened, name: ' XRP ' })).toEqual({});
  });
});
