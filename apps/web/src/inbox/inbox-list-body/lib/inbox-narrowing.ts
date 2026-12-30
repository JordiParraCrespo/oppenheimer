import type { ProjectEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';
import type { facetCounts, InboxFilter } from '../../lib/inbox-filter';
import { ALL_PROJECTS, NO_PROJECT } from '../../lib/inbox-search';

type Projects = readonly Pick<ProjectEntity, 'id' | 'name'>[];

/** The Project facet's options: All first, every project with an item, then No project if one has none. */
export function projectOptions(
  projects: Projects,
  counts: Pick<ReturnType<typeof facetCounts>, 'projects' | 'all'>,
  t: TFunction,
) {
  const options = [
    { value: ALL_PROJECTS, label: t('inbox.project.all'), count: counts.all },
    ...projects.map((project) => ({
      value: project.id,
      label: project.name,
      count: counts.projects.get(project.id),
    })),
    {
      value: NO_PROJECT,
      label: t('inbox.project.none'),
      count: counts.projects.get(NO_PROJECT),
    },
  ];
  return options.flatMap(({ count, ...option }) =>
    count === undefined ? [] : [{ ...option, count }],
  );
}

/** The facets the list is narrowed by, in words, each for a chip that clears it. */
export function narrowedFacets(
  filter: InboxFilter,
  projects: Projects,
  t: TFunction,
): { key: 'type' | 'project'; label: string }[] {
  const facets: { key: 'type' | 'project'; label: string }[] = [];
  if (filter.type !== 'all') {
    facets.push({
      key: 'type',
      label: t('inbox.filter.typeChip', { value: t(`inbox.type.${filter.type}`) }),
    });
  }
  if (filter.project !== null) {
    const name = projects.find((project) => project.id === filter.project)?.name ?? '';
    facets.push({
      key: 'project',
      label: t('inbox.filter.projectChip', {
        value: filter.project === NO_PROJECT ? t('inbox.project.none') : name,
      }),
    });
  }
  return facets;
}
