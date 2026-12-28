import { useProject } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';

/**
 * "in <project>" for the meta line of a tab narrowed to a project; nothing
 * for every project, or while its name has not answered. Read by id: the
 * picker can narrow to a project past the walk of every project.
 */
export function useAnalyticsProjectLabel(projectId: string | undefined): string | undefined {
  const { t } = useTranslation();
  const { data: project } = useProject(projectId);
  if (projectId === undefined || project === undefined) return undefined;
  return project.isUnassigned
    ? t('analytics.project.inNone')
    : t('analytics.project.in', { name: project.name });
}
