import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { narrowedFacets, projectOptions } from '../inbox-list-body/lib/inbox-narrowing';
import { ALL_PROJECTS, NO_PROJECT } from '../lib/inbox-search';

const t = ((key: string, words?: object) =>
  words ? `${key} ${Object.values(words).join(' ')}` : key) as unknown as TFunction;

const projects = [
  { id: 'p-1', name: 'Web' },
  { id: 'p-2', name: 'Billing' },
];

/** The facet never offers a project that would empty the list. */
describe('projectOptions', () => {
  it('offers All, the projects with an item, and No project only when one has none', () => {
    const counts = new Map([['p-2', 3]]);
    expect(
      projectOptions(projects, { all: 3, projects: counts }, t).map((option) => option.value),
    ).toEqual([ALL_PROJECTS, 'p-2']);
    counts.set(NO_PROJECT, 1);
    expect(projectOptions(projects, { all: 4, projects: counts }, t).at(-1)).toEqual({
      value: NO_PROJECT,
      label: 'inbox.project.none',
      count: 1,
    });
  });
});

/** Without a chip a narrowed list and an empty one look the same. */
describe('narrowedFacets', () => {
  it('is empty when nothing is narrowed', () => {
    expect(narrowedFacets({ type: 'all', project: null }, projects, t)).toEqual([]);
  });

  it('names the type and the project, No project by its own name', () => {
    expect(narrowedFacets({ type: 'pull', project: 'p-1' }, projects, t)).toEqual([
      { key: 'type', label: 'inbox.filter.typeChip inbox.type.pull' },
      { key: 'project', label: 'inbox.filter.projectChip Web' },
    ]);
    expect(narrowedFacets({ type: 'all', project: NO_PROJECT }, projects, t)[0]?.label).toBe(
      'inbox.filter.projectChip inbox.project.none',
    );
  });
});
