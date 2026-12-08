import { SearchableFacetSelect, type SearchListOption } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { useAnalyticsProjectChoice } from '../hooks/use-analytics-project-choice';

/** The picker's first option: every project. */
const ALL = 'all';

/**
 * The project beside the range: All projects, then the workspace's projects
 * in the order Plan lists them, the Unassigned one last as No project. A
 * project that is gone reads as All projects (the hook drops it). While the
 * names load, or when they failed, a picked project still reads as picked,
 * never as All projects, and the list says why it is short.
 */
export function AnalyticsProjectPicker() {
  const { t } = useTranslation();
  const { projects, failed, projectId, setProject } = useAnalyticsProjectChoice();
  const unassigned = projects?.find((row) => row.isUnassigned);
  const options: SearchListOption[] = [
    { value: ALL, label: t('analytics.project.all') },
    ...(projects ?? [])
      .filter((row) => !row.isUnassigned)
      .map((row) => ({ value: row.id, label: row.name })),
    ...(unassigned ? [{ value: unassigned.id, label: t('analytics.project.none') }] : []),
  ];
  if (projects === undefined) {
    if (projectId !== undefined) {
      options.push({ value: projectId, label: t('analytics.project.picked'), disabled: true });
    }
    options.push({
      value: '',
      label: failed ? t('analytics.project.loadFailed') : t('analytics.project.loading'),
      disabled: true,
    });
  }

  return (
    <SearchableFacetSelect
      label={t('analytics.project.label')}
      options={options}
      value={projectId ?? ALL}
      onValueChange={(value) => setProject(value === ALL ? undefined : value)}
      searchPlaceholder={t('common.search.projects')}
      emptyText={(query) => t('common.search.noMatch', { query })}
    />
  );
}
