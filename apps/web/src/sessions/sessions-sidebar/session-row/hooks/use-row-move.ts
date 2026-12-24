import type { ProjectEntity, SessionEntity } from '@oppenheimer/frontend-consumer';
import { useMoveSession, useProjectsSnapshot } from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Moving a session to another project from its row: `choose` keeps the project
 * picked, for the toast to name, and `move` sends the write. The toast is the
 * hook's own, not `mutate`'s: a moved row lands in another group, and the row
 * that asked unmounts before the write settles.
 */
export function useRowMove(session: SessionEntity, onWrite: (error: Error | null) => void) {
  const { t } = useTranslation();
  // The projects are read, not subscribed to: only a move's toast names one, and a closed row then
  // pays nothing when a project changes. The move pane searches them itself while it is up.
  const projectsSnapshot = useProjectsSnapshot();
  const chosen = useRef<ProjectEntity | null>(null);
  const move = useMoveSession({
    onSuccess: (moved, { projectId }) => {
      onWrite(null);
      // The pick, which may be past the walk of every project; else the walk.
      const target =
        (chosen.current?.id === projectId ? chosen.current : undefined) ??
        projectsSnapshot()?.find((project) => project.id === projectId);
      const project = target?.isUnassigned ? t('projects.unassigned') : (target?.name ?? '');
      notifySuccess('sessionMoved', { name: moved.name, project });
    },
    onError: onWrite,
  });

  return {
    choose: (project: ProjectEntity) => {
      chosen.current = project;
    },
    move: (projectId: string) => move.mutate({ id: session.id, projectId }),
  };
}
