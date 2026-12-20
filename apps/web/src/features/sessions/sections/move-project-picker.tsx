import { Button, DropdownMenuItem } from '@oppenheimer/design-system-web';
import type { ProjectEntity } from '@oppenheimer/frontend-consumer';
import { useProject, useProjectPicker } from '@oppenheimer/frontend-consumer/react';
import { useTranslation } from 'react-i18next';
import { MoveProjectList } from '../components/move-project-list';
import { moveProjectOptions } from '../lib/session-groups';

/**
 * Move to project…'s list, searched on the API, so a project past the walk of
 * every project is a target too. With nothing typed, the project the sessions
 * share leads, ticked and not a target, then the API's first page; a failed
 * search says so with Retry. Mounted only while the move pane is up, so a
 * closed row's menu reads nothing.
 */
export function MoveProjectPicker({
  current,
  onPick,
  size,
}: {
  /** The project every moving session is in, or null. */
  current: string | null;
  onPick: (project: ProjectEntity) => void;
  size?: 'sm' | 'md';
}) {
  const { t } = useTranslation();
  const picker = useProjectPicker(t('projects.unassigned'));
  const { data: currentProject } = useProject(current ?? undefined);
  const rows = [
    ...(currentProject && !picker.query ? [currentProject] : []),
    ...picker.items,
  ].filter((row, index, all) => all.findIndex((each) => each.id === row.id) === index);

  if (!picker.query && !picker.loading && !picker.failed && rows.length === 0)
    return <DropdownMenuItem disabled>{t('sessions.sidebar.moveNone')}</DropdownMenuItem>;

  return (
    <MoveProjectList
      size={size}
      options={moveProjectOptions(t, rows, current)}
      value={current}
      onPick={(projectId) => {
        const project = rows.find((row) => row.id === projectId);
        if (project) onPick(project);
      }}
      search={{
        onQueryChange: picker.search,
        loading: picker.loading,
        loadingText: t('common.projectPicker.loading'),
        more: picker.more > 0 ? t('common.projectPicker.more', { count: picker.more }) : undefined,
        failed: picker.failed ? (
          <>
            {t('common.projectPicker.failed')}
            <Button size="sm" variant="outline" onClick={picker.retry}>
              {t('common.retry')}
            </Button>
          </>
        ) : undefined,
      }}
    />
  );
}
