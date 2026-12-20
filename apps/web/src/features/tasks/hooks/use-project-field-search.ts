import { useProjectPicker } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';
import type { ProjectFieldSearch } from '../components/project-select-row';

/**
 * The task and milestone dialogs' Project field, searched on the API as the
 * reader types (`useProjectPicker`), each project named as the dialogs name
 * it: Unassigned under its translated name.
 */
export function useProjectFieldSearch(): ProjectFieldSearch {
  const { t } = useTranslation();
  const unassigned = t('tasks.sidebar.unassigned');
  const picker = useProjectPicker(unassigned);
  return {
    projects: picker.projects.map((row) => ({
      id: row.id,
      name: row.isUnassigned ? unassigned : row.name,
    })),
    onQueryChange: picker.search,
    loading: picker.loading,
    more: picker.more,
    failed: picker.failed !== null,
    retry: picker.retry,
  };
}
