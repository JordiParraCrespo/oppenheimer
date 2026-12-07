import { useProjects } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';

/**
 * "In <project>" for the meta line when the tab is narrowed to a project;
 * nothing for every project, or while the names have not answered.
 */
export function useAnalyticsProjectLabel(projectId: string | undefined): string | undefined {
  const { t } = useTranslation();
  const { data: project } = useProjects({
    select: (rows) => rows.find((row) => row.id === projectId),
  });
  if (projectId === undefined || project === undefined) return undefined;
  return project.isUnassigned
    ? t('analytics.project.inNone')
    : t('analytics.project.in', { name: project.name });
}
