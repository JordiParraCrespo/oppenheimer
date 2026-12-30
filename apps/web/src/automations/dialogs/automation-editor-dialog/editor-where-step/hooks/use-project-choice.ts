import { type useProject, useProjectPicker } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';

/** The picked project's own read. */
export type ProjectRead = ReturnType<typeof useProject>;

/** Why a project's read has no answer to give yet. */
function unreadState(read: ProjectRead): 'failed' | 'pending' | null {
  if (read.isError) return 'failed';
  return read.isPending ? 'pending' : null;
}

/**
 * Choosing the automation's project. The projects are the API's answer to
 * what is typed, and the picked one is read by its id (`projectRead`), so it
 * is named whatever page it is on: until that read answers the field cannot
 * name it (`unread`), and a failure of either is said, with Retry.
 */
export function useProjectChoice(projectId: string | null, projectRead: ProjectRead) {
  const { t } = useTranslation();
  const picker = useProjectPicker(t('projects.unassigned'));
  const project = projectRead.data;
  const unread = projectId !== null && project === undefined ? unreadState(projectRead) : null;

  return {
    projects: [...(project ? [project] : []), ...picker.items].filter(
      (row, index, all) =>
        !row.isUnassigned && all.findIndex((other) => other.id === row.id) === index,
    ),
    unread,
    search: picker.search,
    more: picker.more,
    loading: picker.loading || unread === 'pending',
    failed: Boolean(picker.failed) || unread === 'failed',
    retry: () => {
      if (picker.failed) picker.retry();
      if (projectRead.isError) void projectRead.refetch();
    },
  };
}
