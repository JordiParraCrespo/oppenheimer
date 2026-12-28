import { useProjectPicker } from '@oppenheimer/frontend-consumer/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectFieldSearch } from '../components/project-select-row';

/**
 * The task and milestone dialogs' Project field, searched on the API as the
 * reader types (`useProjectPicker`), each project named as the dialogs name
 * it: Unassigned under its translated name. The project picked from an
 * answer is remembered, so the field keeps naming it once the search clears:
 * it may be past the walk of every project the dialog's list holds.
 */
export function useProjectFieldSearch(): ProjectFieldSearch {
  const { t } = useTranslation();
  const unassigned = t('tasks.sidebar.unassigned');
  const picker = useProjectPicker(unassigned);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const projects = picker.items.map((row) => ({
    id: row.id,
    name: row.isUnassigned ? unassigned : row.name,
  }));
  return {
    projects,
    picked,
    onPicked: (id) => setPicked(projects.find((project) => project.id === id) ?? picked),
    onQueryChange: picker.search,
    loading: picker.loading,
    more: picker.more,
    failed: picker.failed !== null,
    retry: picker.retry,
  };
}
